import { describe, expect, it, vi } from 'vitest';
import { DeviceRemoteAdministrationService } from '#apps/admin/DeviceRemoteAdministrationService.mjs';

const ACTIONS = [
  'screen-on',
  'screen-off',
  'set-brightness',
  'load-start-url',
  'load-url',
  'refresh',
  'reset-webview',
  'foreground',
  'restart-app',
  'kiosk-lock',
  'kiosk-unlock',
  'maintenance-enable',
  'maintenance-disable',
  'overlay-message',
  'set-volume',
  'speak',
  'launch-app',
  'reboot',
  'owner-release',
  'owner-resume',
  'home-lock',
];

function buildGateway(overrides = {}) {
  return {
    readStatus: vi.fn(async () => ({ device: { id: 'tablet' }, summary: {}, details: {} })),
    captureScreenshot: vi.fn(async () => ({ buffer: Buffer.from('png'), contentType: 'image/png' })),
    readTypedSettings: vi.fn(async () => [
      { key: 'webview.loadTimeoutSec', type: 'integer', value: 20 },
      { key: 'webview.immersive', type: 'boolean', value: true },
      { key: 'webview.homeLabel', type: 'string', value: 'Home' },
    ]),
    executeAction: vi.fn(async () => ({ status: 'OK' })),
    writeSetting: vi.fn(async () => ({ status: 'OK' })),
    ...overrides,
  };
}

function expectInvalid(promise, field) {
  return expect(promise).rejects.toMatchObject({
    name: 'ValidationError',
    code: 'INVALID_REMOTE_DEVICE_INPUT',
    context: { field },
  });
}

describe('DeviceRemoteAdministrationService', () => {
  it('publishes the exact safe action surface with normalized status', async () => {
    const gateway = buildGateway();
    const service = new DeviceRemoteAdministrationService({ gateway });
    const result = await service.getStatus('tablet');

    expect(result.ok).toBe(true);
    expect(result.capabilities.actions).toEqual(ACTIONS);
    expect(result.capabilities.actions).not.toContain('inject-js');
    expect(result.fetchedAt).toEqual(expect.any(String));
    expect(gateway.readStatus).toHaveBeenCalledWith('tablet');
  });

  it('offers only the actions the device says it can carry out, and never one it does not know', async () => {
    const gateway = buildGateway({
      readStatus: vi.fn(async () => ({
        device: { id: 'tablet' }, summary: {}, details: {},
        actions: ['screen-on', 'home-lock', 'reboot', 'inject-js'],
      })),
    });
    const result = await new DeviceRemoteAdministrationService({ gateway }).getStatus('tablet');
    expect(result.capabilities.actions).toEqual(['screen-on', 'reboot', 'home-lock']);
    expect(result).not.toHaveProperty('actions');
  });

  it('home-lock takes no parameters', async () => {
    const gateway = buildGateway();
    const service = new DeviceRemoteAdministrationService({ gateway });
    await service.performAction('tablet', 'home-lock', {});
    expect(gateway.executeAction).toHaveBeenCalledWith('tablet', 'home-lock', {});
    await expectInvalid(service.performAction('tablet', 'home-lock', { unlock: true }), 'unlock');
  });

  it('passes screenshot capture through without altering binary data', async () => {
    const screenshot = { buffer: Buffer.from('png'), contentType: 'image/png', capturedAt: 'now' };
    const gateway = buildGateway({ captureScreenshot: vi.fn(async () => screenshot) });
    const service = new DeviceRemoteAdministrationService({ gateway });

    await expect(service.getScreenshot('tablet')).resolves.toBe(screenshot);
    expect(gateway.captureScreenshot).toHaveBeenCalledWith('tablet');
  });

  it('masks every credential-like key, whatever its type', async () => {
    const service = new DeviceRemoteAdministrationService({
      gateway: buildGateway({
        readTypedSettings: vi.fn(async () => [
          { key: 'auth.password', type: 'string', value: 'hidden' },
          { key: 'api.secret', type: 'string', value: 'hidden' },
          { key: 'pairing.accessToken', type: 'string', value: 'hidden' },
          { key: 'device.credential', type: 'string', value: 'hidden' },
          { key: 'webview.immersive', type: 'boolean', value: true },
        ]),
      }),
    });

    const result = await service.getSettings('tablet');
    for (const key of ['auth.password', 'api.secret', 'pairing.accessToken', 'device.credential']) {
      expect(result.settings.find(setting => setting.key === key)).toMatchObject({
        value: null,
        sensitive: true,
        editable: false,
      });
    }
    expect(result.settings.find(setting => setting.key === 'webview.immersive')).toMatchObject({
      value: true, type: 'boolean', editable: true, sensitive: false,
    });
    expect(result.settings.map(setting => setting.key)).toEqual(
      [...result.settings.map(setting => setting.key)].sort((left, right) => left.localeCompare(right)),
    );
  });

  it.each([
    ['screen-on', {}, {}],
    ['screen-off', {}, {}],
    ['set-brightness', { level: '137' }, { level: 137 }],
    ['load-start-url', {}, {}],
    ['load-url', { url: 'https://example.test/a?b=1' }, { url: 'https://example.test/a?b=1' }],
    ['refresh', {}, {}],
    ['reset-webview', {}, {}],
    ['foreground', {}, {}],
    ['restart-app', {}, {}],
    ['kiosk-lock', {}, {}],
    ['kiosk-unlock', {}, {}],
    ['maintenance-enable', {}, {}],
    ['maintenance-disable', {}, {}],
    ['overlay-message', { text: '  Dinner is ready  ' }, { text: 'Dinner is ready' }],
    ['overlay-message', { text: '   ' }, { text: '' }],
    ['set-volume', { level: '42' }, { level: 42 }],
    ['speak', { text: '  Hello  ', locale: 'en_US' }, { text: 'Hello', locale: 'en-US' }],
    ['launch-app', { package: 'org.example.player_2' }, { package: 'org.example.player_2' }],
    ['reboot', {}, {}],
    ['owner-release', {}, {}],
    ['owner-resume', {}, {}],
  ])('normalizes and executes %s', async (action, input, expected) => {
    const gateway = buildGateway();
    const service = new DeviceRemoteAdministrationService({ gateway });

    await expect(service.performAction('tablet', action, input)).resolves.toMatchObject({
      ok: true,
      action,
    });
    expect(gateway.executeAction).toHaveBeenCalledWith('tablet', action, expected);
  });

  it.each([
    ['set-brightness', { level: -1 }, 'level'],
    ['set-brightness', { level: 256 }, 'level'],
    ['set-brightness', { level: 1.5 }, 'level'],
    ['set-volume', { level: 101 }, 'level'],
    ['set-volume', { level: '' }, 'level'],
    ['load-url', { url: 'javascript:alert(1)' }, 'url'],
    ['load-url', { url: '/relative' }, 'url'],
    ['load-url', { url: 'file:///tmp/private' }, 'url'],
    ['overlay-message', { text: 'x'.repeat(501) }, 'text'],
    ['speak', { text: '' }, 'text'],
    ['speak', { text: 'x'.repeat(501) }, 'text'],
    ['speak', { text: 'hello', locale: 'english-US' }, 'locale'],
    ['launch-app', { package: 'bad package' }, 'package'],
    ['launch-app', { package: 'singleword' }, 'package'],
    ['launch-app', { package: 'org.example;rm' }, 'package'],
    ['load-url', { url: 'https://example.test/', host: 'attacker.test' }, 'host'],
    ['launch-app', { package: 'org.example.player', intent: 'android.intent.action.VIEW' }, 'intent'],
    ['screen-on', { debug: true }, 'debug'],
    ['screen-on', [], 'params'],
    ['screen-on', 'host=attacker.test', 'params'],
    ['inject-js', { code: 'alert(1)' }, 'action'],
    ['shell', { command: 'id' }, 'action'],
  ])('rejects unsafe or malformed action input %# before reaching the gateway', async (action, input, field) => {
    const gateway = buildGateway();
    const service = new DeviceRemoteAdministrationService({ gateway });

    await expectInvalid(service.performAction('tablet', action, input), field);
    expect(gateway.executeAction).not.toHaveBeenCalled();
  });

  it.each([
    ['screensaver-start', {}],
    ['screensaver-stop', {}],
  ])('refuses %s, which the kiosk app has no equivalent for', async (action, input) => {
    const gateway = buildGateway();
    const service = new DeviceRemoteAdministrationService({ gateway });
    await expectInvalid(service.performAction('tablet', action, input), 'action');
    expect(gateway.executeAction).not.toHaveBeenCalled();
  });

  it.each([
    ['webview.loadTimeoutSec', '30', 30],
    ['webview.immersive', false, false],
    ['webview.homeLabel', '  Kitchen  ', 'Kitchen'],
  ])('normalizes typed setting %s', async (key, input, expected) => {
    const gateway = buildGateway();
    const service = new DeviceRemoteAdministrationService({ gateway });

    await expect(service.updateSetting('tablet', key, input)).resolves.toMatchObject({
      ok: true,
      setting: { key, value: expected, editable: true, sensitive: false },
    });
    expect(gateway.writeSetting).toHaveBeenCalledWith('tablet', key, expected);
  });

  it.each([
    ['webview.immersive', 'true', 'value'],
    ['webview.loadTimeoutSec', 0.5, 'value'],
    ['auth.password', 'replacement-secret', 'key'],
    ['keepScreenOn', false, 'key'],
    ['injectJsCode', 'alert(1)', 'key'],
  ])('rejects an unlisted or invalid setting input %#', async (key, value, field) => {
    const gateway = buildGateway();
    const service = new DeviceRemoteAdministrationService({ gateway });

    await expectInvalid(service.updateSetting('tablet', key, value), field);
    expect(gateway.writeSetting).not.toHaveBeenCalled();
  });

  it('logs mutation metadata without logging URLs, speech, overlay text, or setting values', async () => {
    const gateway = buildGateway();
    const logger = { info: vi.fn(), warn: vi.fn() };
    const service = new DeviceRemoteAdministrationService({ gateway, logger });

    await service.performAction('tablet', 'speak', { text: 'private words', locale: 'en-US' });
    await service.updateSetting('tablet', 'webview.homeLabel', 'https://private.example/path');
    const logs = JSON.stringify(logger.info.mock.calls);

    expect(logs).toContain('tablet');
    expect(logs).toContain('speak');
    expect(logs).toContain('webview.homeLabel');
    expect(logs).not.toContain('private words');
    expect(logs).not.toContain('private.example');
  });

  it('logs stable failure metadata and rethrows gateway errors', async () => {
    const error = Object.assign(new Error('private upstream detail'), { code: 'DAYLIGHT_ANDROID_TIMEOUT' });
    const gateway = buildGateway({
      executeAction: vi.fn(async () => { throw error; }),
      writeSetting: vi.fn(async () => { throw error; }),
    });
    const logger = { info: vi.fn(), warn: vi.fn() };
    const service = new DeviceRemoteAdministrationService({ gateway, logger });

    await expect(service.performAction('tablet', 'screen-on')).rejects.toBe(error);
    await expect(service.updateSetting('tablet', 'webview.immersive', true)).rejects.toBe(error);
    expect(JSON.stringify(logger.warn.mock.calls)).not.toContain('private upstream detail');
    expect(logger.warn).toHaveBeenCalledTimes(2);
  });
});
