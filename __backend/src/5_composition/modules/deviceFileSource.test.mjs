import { describe, it, expect, vi } from 'vitest';
import { createDeviceFileSource, findDeviceFileSource } from './deviceFileSource.mjs';
import { XploreFileSource } from '#adapters/devices/XploreFileSource.mjs';
import { DaylightAndroidFileSource } from '#adapters/devices/DaylightAndroidFileSource.mjs';

const quiet = () => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() });
const httpClient = { get: vi.fn(), post: vi.fn(), delete: vi.fn() };
const spyFactories = () => ({ xplore: vi.fn(() => ({ kind: 'xplore' })), daylightAndroid: vi.fn(() => ({ kind: 'daylight' })) });

describe('createDeviceFileSource', () => {
  it('builds X-plore from host and port', () => {
    const source = createDeviceFileSource({
      deviceId: 'tv', device: { file_server: { provider: 'xplore', host: 'h', port: 1111 } }, httpClient, logger: quiet(),
    });
    expect(source).toBeInstanceOf(XploreFileSource);
  });

  it('builds daylight-android from content_control, with the token from the auth file', () => {
    const factories = spyFactories();
    const configService = { getHouseholdAuth: vi.fn(() => ({ tv: { token: 'tok' } })) };
    const logger = quiet();
    createDeviceFileSource({
      deviceId: 'tv',
      device: {
        content_control: { provider: 'daylight-android', host: 'h', port: 8780, auth_ref: 'daylight-android' },
        file_server: { provider: 'daylight-android' },
      },
      configService, httpClient, logger, factories,
    });
    expect(configService.getHouseholdAuth).toHaveBeenCalledWith('daylight-android');
    expect(factories.daylightAndroid).toHaveBeenCalledWith(
      { host: 'h', port: 8780, token: 'tok' },
      { httpClient, logger },
    );
  });

  it('lets file_server override host, port and auth_ref, and ignores an inline token', () => {
    const factories = spyFactories();
    const configService = { getHouseholdAuth: vi.fn(name => (name === 'files' ? { tv: { token: 'tok2' } } : {})) };
    const logger = quiet();
    createDeviceFileSource({
      deviceId: 'tv',
      device: {
        content_control: { provider: 'daylight-android', host: 'h', port: 8780, auth_ref: 'daylight-android' },
        file_server: { provider: 'daylight-android', host: 'h2', port: 9000, auth_ref: 'files', token: 'inline' },
      },
      configService, httpClient, logger, factories,
    });
    expect(factories.daylightAndroid.mock.calls[0][0]).toEqual({ host: 'h2', port: 9000, token: 'tok2' });
    expect(logger.warn).toHaveBeenCalledWith('deviceFactory.inlineTokenIgnored', { deviceId: 'tv', block: 'file_server' });
    expect(JSON.stringify(logger.warn.mock.calls)).not.toContain('inline"');
  });

  it('builds a real DaylightAndroidFileSource by default', () => {
    const source = createDeviceFileSource({
      deviceId: 'tv',
      device: { file_server: { provider: 'daylight-android', host: 'h' } },
      httpClient, logger: quiet(),
    });
    expect(source).toBeInstanceOf(DaylightAndroidFileSource);
  });

  it('returns null, with a warning, for an unknown provider or a missing address', () => {
    const logger = quiet();
    expect(createDeviceFileSource({ deviceId: 'tv', device: { file_server: { provider: 'ftp' } }, httpClient, logger })).toBeNull();
    expect(createDeviceFileSource({ deviceId: 'tv', device: { file_server: { provider: 'xplore' } }, httpClient, logger })).toBeNull();
    expect(createDeviceFileSource({
      deviceId: 'tv',
      device: { content_control: { provider: 'fully-kiosk', host: 'h' }, file_server: { provider: 'daylight-android' } },
      httpClient, logger,
    })).toBeNull();
    expect(logger.warn).toHaveBeenCalledWith('deviceFileSource.unsupportedProvider', { deviceId: 'tv', provider: 'ftp' });
    expect(logger.warn).toHaveBeenCalledWith('deviceFileSource.incomplete', { deviceId: 'tv', provider: 'xplore' });
    expect(logger.warn).toHaveBeenCalledWith('deviceFileSource.incomplete', { deviceId: 'tv', provider: 'daylight-android' });
  });

  it('returns null for a device without file_server', () => {
    expect(createDeviceFileSource({ deviceId: 'tv', device: {}, httpClient })).toBeNull();
  });
});

describe('findDeviceFileSource', () => {
  it('builds from the first device with a file_server block', () => {
    const factories = spyFactories();
    const configService = {
      getHouseholdDevices: () => ({
        devices: {
          kitchen: { type: 'panel' },
          tv: { file_server: { provider: 'xplore', host: 'h', port: 1111 } },
        },
      }),
    };
    expect(findDeviceFileSource({ configService, httpClient, logger: quiet(), factories })).toEqual({ kind: 'xplore' });
  });

  it('returns null when no device serves files', () => {
    expect(findDeviceFileSource({ configService: { getHouseholdDevices: () => ({ devices: {} }) }, httpClient })).toBeNull();
  });
});
