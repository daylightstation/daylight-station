/**
 * XploreFileSource - files on a device, served by the X-plore file manager's
 * WiFi server.
 *
 *   GET http://<host>:<port><dir>?cmd=list   → {"files":[{"n":"x.lpl","size":123,"time":1733700000000,...}]}
 *   GET http://<host>:<port><file>?cmd=file  → raw bytes
 *
 * X-plore's listing words (`n`, `time`) stop here; callers get the port's
 * DeviceFileEntry. `time` is read as epoch milliseconds, which is how the
 * RetroArch sync has always used it for save timestamps.
 *
 * @module adapters/devices
 */
import {
  IDeviceFileSource,
  DeviceFileSourceError,
  DeviceFileErrorCode,
  contentTypeForName,
} from '#apps/devices/ports/IDeviceFileSource.mjs';

const LIST_TIMEOUT_MS = 10_000;
const READ_TIMEOUT_MS = 15_000;
const DIRECTORY_TYPES = new Set(['dir', 'directory', 'folder']);

export class XploreFileSource extends IDeviceFileSource {
  #baseUrl;
  #httpClient;

  constructor({ host, port } = {}, { httpClient } = {}) {
    super();
    if (!host || !port) throw new Error('XploreFileSource requires host and port');
    if (typeof httpClient?.get !== 'function') throw new Error('XploreFileSource requires httpClient');
    this.#baseUrl = `http://${host}:${port}`;
    this.#httpClient = httpClient;
  }

  async list(path) {
    const response = await this.#get(path, 'list', { timeout: LIST_TIMEOUT_MS });
    const files = response.data?.files;
    if (!Array.isArray(files)) {
      throw new DeviceFileSourceError(DeviceFileErrorCode.UNAVAILABLE, 'X-plore listing had no files', { path });
    }
    return files
      .filter((file) => typeof file?.n === 'string' && file.n)
      .map((file) => ({
        name: file.n,
        isDirectory: file.dir === true || DIRECTORY_TYPES.has(String(file.type || '').toLowerCase()),
        size: finite(file.size),
        modifiedMs: finite(file.time),
      }));
  }

  async read(path) {
    const response = await this.#get(path, 'file', { timeout: READ_TIMEOUT_MS, responseType: 'arraybuffer' });
    const header = headerValue(response.headers, 'content-type');
    return {
      contentType: header || contentTypeForName(path),
      bytes: Buffer.isBuffer(response.data) ? response.data : Buffer.from(response.data || []),
    };
  }

  async #get(path, cmd, config) {
    const url = `${this.#baseUrl}${encodePath(path)}?cmd=${cmd}`;
    let response;
    try {
      response = await this.#httpClient.get(url, { ...config, validateStatus: () => true });
    } catch (error) {
      if (!error?.response?.status) {
        throw new DeviceFileSourceError(DeviceFileErrorCode.UNAVAILABLE, `X-plore did not answer: ${error?.message || 'request failed'}`, { path });
      }
      response = error.response;
    }
    const status = response?.status ?? 200;
    if (status >= 200 && status < 300) return response;
    const code = status === 404 ? DeviceFileErrorCode.NOT_FOUND
      : status === 403 ? DeviceFileErrorCode.FORBIDDEN
        : status === 413 ? DeviceFileErrorCode.TOO_LARGE
          : DeviceFileErrorCode.UNAVAILABLE;
    throw new DeviceFileSourceError(code, `X-plore HTTP ${status}`, { path });
  }
}

/** Encode each segment of an absolute path, keeping its slashes. */
function encodePath(path) {
  return String(path).split('/').map(encodeURIComponent).join('/');
}

function finite(value) {
  const number = Number(value);
  return value != null && Number.isFinite(number) ? number : null;
}

function headerValue(headers, name) {
  if (!headers) return null;
  const value = typeof headers.get === 'function' ? headers.get(name) : headers[name];
  return typeof value === 'string' && value ? value : null;
}

export default XploreFileSource;
