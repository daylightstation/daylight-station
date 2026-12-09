import { describe, it, expect, vi } from 'vitest';
import { XploreFileSource } from './XploreFileSource.mjs';
import { isDeviceFileSource, DeviceFileSourceError } from '#apps/devices/ports/IDeviceFileSource.mjs';

function build(respond) {
  const httpClient = { get: vi.fn(async (url, config) => respond(url, config)) };
  return { source: new XploreFileSource({ host: 'device.test', port: 1111 }, { httpClient }), httpClient };
}

describe('XploreFileSource', () => {
  it('implements IDeviceFileSource and needs host, port and an http client', () => {
    const httpClient = { get: vi.fn() };
    expect(isDeviceFileSource(new XploreFileSource({ host: 'h', port: 1 }, { httpClient }))).toBe(true);
    expect(() => new XploreFileSource({ port: 1 }, { httpClient })).toThrow(/host and port/);
    expect(() => new XploreFileSource({ host: 'h', port: 1 }, {})).toThrow(/httpClient/);
  });

  it('lists with cmd=list and maps X-plore\'s fields onto the port', async () => {
    const { source, httpClient } = build(() => ({
      status: 200,
      data: {
        files: [
          { n: 'Nintendo 64.lpl', size: 456, time: 1733700000000, type: 'file' },
          { n: 'archive', type: 'dir' },
          { n: 'Example.srm', time: '1733800000000' },
          { size: 9 },
        ],
      },
    }));

    const entries = await source.list('/storage/emulated/0/RetroArch/playlists');

    expect(entries).toEqual([
      { name: 'Nintendo 64.lpl', isDirectory: false, size: 456, modifiedMs: 1733700000000 },
      { name: 'archive', isDirectory: true, size: null, modifiedMs: null },
      { name: 'Example.srm', isDirectory: false, size: null, modifiedMs: 1733800000000 },
    ]);
    expect(httpClient.get.mock.calls[0][0]).toBe('http://device.test:1111/storage/emulated/0/RetroArch/playlists?cmd=list');
  });

  it('reads bytes with cmd=file, encoding each path segment', async () => {
    const png = Buffer.from([0x89, 0x50]);
    const { source, httpClient } = build(() => ({ status: 200, data: png.buffer.slice(png.byteOffset, png.byteOffset + 2), headers: { 'content-type': 'image/png' } }));

    const file = await source.read('/thumbs/Nintendo 64/Named_Boxarts/Mario Kart #1.png');

    expect(file.contentType).toBe('image/png');
    expect(file.bytes.equals(png)).toBe(true);
    const [url, config] = httpClient.get.mock.calls[0];
    expect(url).toBe('http://device.test:1111/thumbs/Nintendo%2064/Named_Boxarts/Mario%20Kart%20%231.png?cmd=file');
    expect(config.responseType).toBe('arraybuffer');
  });

  it('falls back to a content type by extension', async () => {
    const { source } = build(() => ({ status: 200, data: Buffer.from('{}'), headers: {} }));
    expect((await source.read('/p/Nintendo 64.lpl')).contentType).toBe('application/json');
  });

  it.each([[404, 'not_found'], [403, 'forbidden'], [413, 'too_large'], [502, 'unavailable']])(
    'maps HTTP %s to %s', async (status, code) => {
      const { source } = build(() => ({ status, data: '' }));
      const error = await source.read('/x.png').catch(e => e);
      expect(error).toBeInstanceOf(DeviceFileSourceError);
      expect(error.code).toBe(code);
      expect(error.path).toBe('/x.png');
    },
  );

  it('maps a client that throws on status, or a dead connection', async () => {
    const thrown = build(() => { throw Object.assign(new Error('nope'), { response: { status: 404 } }); });
    await expect(thrown.source.read('/x.png')).rejects.toMatchObject({ code: 'not_found' });
    const dead = build(() => { throw new Error('connect ECONNREFUSED'); });
    await expect(dead.source.list('/x')).rejects.toMatchObject({ code: 'unavailable' });
  });

  it('rejects a listing without files', async () => {
    const { source } = build(() => ({ status: 200, data: '<html>' }));
    await expect(source.list('/x')).rejects.toMatchObject({ code: 'unavailable' });
  });
});
