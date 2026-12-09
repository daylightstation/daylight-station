import { IRemoteThumbnailSource } from "../../../../__capabilities/content-catalog/server/application/proxy/ports/IRemoteThumbnailSource.mjs";

/**
 * RetroArch thumbnails read from the device's own storage through
 * IDeviceFileSource. Which program on the device serves the file is the
 * file source's business (devices.yml `file_server.provider`), not this one's.
 *
 * `thumbnailId` is the decoded path below the thumbnails directory
 * (`Nintendo 64/Named_Boxarts/Mario Kart 64 (USA).png`).
 */
export class DeviceFileThumbnailSource extends IRemoteThumbnailSource {
  #fileSource;
  #thumbnailsPath;

  constructor({ fileSource, thumbnailsPath } = {}) {
    super();
    if (typeof fileSource?.read !== 'function') throw new Error('DeviceFileThumbnailSource requires fileSource');
    if (!thumbnailsPath) throw new Error('DeviceFileThumbnailSource requires thumbnailsPath');
    this.#fileSource = fileSource;
    this.#thumbnailsPath = String(thumbnailsPath).replace(/\/+$/, '');
  }

  async fetchThumbnail(thumbnailId) {
    const file = await this.#fileSource.read(`${this.#thumbnailsPath}/${thumbnailId}`);
    return {
      contentType: file.contentType || 'image/png',
      artifact: file.bytes,
    };
  }
}

export default DeviceFileThumbnailSource;
