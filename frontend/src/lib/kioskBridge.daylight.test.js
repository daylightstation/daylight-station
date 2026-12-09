// @vitest-environment daylight-dom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

// The module keeps one-time bind state, so each test loads a fresh copy and
// reads the log through a mocked logger.
const log = { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn(), sampled: vi.fn() };
vi.mock('./logging/Logger.js', () => ({
  default: () => ({ child: () => log }),
}));

const PKG = 'com.retroarch.aarch64';
const ACT = 'com.retroarch.browser.retroactivity.RetroActivityFuture';

/** The page bridge the Android kiosk app injects, per the control API contract. */
function mockDaylight(overrides = {}) {
  const daylight = {
    version: '1.4.0',
    deviceId: 'piano-tablet',
    capabilities: vi.fn(() => '["webview-host","screen-power","app-launcher"]'),
    launch: vi.fn(() => true),
    screen: vi.fn(() => true),
    restartApp: vi.fn(),
    reboot: vi.fn(() => true),
    setBackMode: vi.fn(),
    volume: vi.fn(() => '{"level":40,"index":7,"maxIndex":18}'),
    ...overrides,
  };
  global.daylight = daylight;
  return daylight;
}

const launched = (daylight, call = 0) => JSON.parse(daylight.launch.mock.calls[call][0]);
const warned = event => log.warn.mock.calls.filter(([name]) => name === event).map(([, data]) => data);

let kb;
let listeners;

beforeEach(async () => {
  vi.resetModules();
  Object.values(log).forEach(fn => fn.mockClear());
  // Track listeners this test adds to window so they can be removed again.
  listeners = [];
  const add = window.addEventListener.bind(window);
  vi.spyOn(window, 'addEventListener').mockImplementation((type, handler, options) => {
    listeners.push([type, handler, options]);
    return add(type, handler, options);
  });
  kb = await import('./kioskBridge.js');
});

afterEach(() => {
  for (const [type, handler, options] of listeners) window.removeEventListener(type, handler, options);
  delete global.daylight;
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('kioskBridge on the daylight bridge', () => {
  it('is available', () => {
    mockDaylight();
    expect(kb.isKioskBridgeAvailable()).toBe(true);
  });

  it('launchApp launches the package', () => {
    const daylight = mockDaylight();
    expect(kb.launchApp('org.example.app')).toBe(true);
    expect(launched(daylight)).toEqual({ package: 'org.example.app' });
  });

  it('startApplication sends the second argument as the activity', () => {
    const daylight = mockDaylight();

    expect(kb.startApplication('com.android.settings', 'com.android.settings.Settings$BluetoothSettingsActivity')).toBe(true);
    expect(kb.startApplication('com.android.settings')).toBe(true);

    expect(launched(daylight, 0)).toEqual({
      package: 'com.android.settings',
      activity: 'com.android.settings.Settings$BluetoothSettingsActivity',
    });
    expect(launched(daylight, 1)).toEqual({ package: 'com.android.settings' });
  });

  it('launchAndroidTarget sends an action or a component as an intent URI, and a bare package as a package', () => {
    const daylight = mockDaylight();

    expect(kb.launchAndroidTarget({ action: 'android.settings.BLUETOOTH_SETTINGS' })).toBe(true);
    expect(kb.launchAndroidTarget({ package: 'com.android.settings', activity: '.Main' })).toBe(true);
    expect(kb.launchAndroidTarget({ package: 'org.example.app' })).toBe(true);
    expect(kb.launchAndroidTarget({})).toBe(false);

    expect(launched(daylight, 0)).toEqual({ intent: 'intent:#Intent;action=android.settings.BLUETOOTH_SETTINGS;end' });
    expect(launched(daylight, 1)).toEqual({ intent: 'intent:#Intent;component=com.android.settings/.Main;end' });
    expect(launched(daylight, 2)).toEqual({ package: 'org.example.app' });
    expect(daylight.launch).toHaveBeenCalledTimes(3);
  });

  it('launchIntent sends the encoded intent URI', () => {
    const daylight = mockDaylight();

    expect(kb.launchIntent(PKG, ACT, { ROM: '/a b;c.gb' })).toBe(true);

    expect(launched(daylight)).toEqual({
      intent: `intent:#Intent;component=${PKG}/${ACT};S.ROM=%2Fa%20b%3Bc.gb;end`,
    });
    expect(kb.launchIntent(PKG, ACT, { 'BAD;KEY': 'x' })).toBe(false);
    expect(daylight.launch).toHaveBeenCalledTimes(1);
  });

  it('reports a launch the bridge did not accept', () => {
    mockDaylight({ launch: vi.fn(() => false) });

    expect(kb.launchApp('org.example.app')).toBe(false);
    expect(kb.startApplication('org.example.app')).toBe(false);
    expect(kb.launchIntent(PKG, ACT)).toBe(false);
    expect(kb.launchAndroidTarget({ action: 'x' })).toBe(false);
    expect(kb.launchAndroidTarget({ package: 'org.example.app' })).toBe(false);

    expect(warned('kiosk-bridge.launch.rejected')).toEqual([{ packageName: 'org.example.app', bridge: 'present' }]);
    expect(warned('kiosk-bridge.intent.rejected')).toHaveLength(1);
  });

  it('screenOff and screenOn call daylight.screen with the wanted state', () => {
    const daylight = mockDaylight();

    expect(kb.screenOff()).toBe(true);
    expect(kb.screenOn()).toBe(true);

    expect(daylight.screen.mock.calls).toEqual([[false], [true]]);
  });

  it('screenOff reports a refusal and contains a throw', () => {
    mockDaylight({ screen: vi.fn(() => false) });
    expect(kb.screenOff()).toBe(false);
    expect(kb.screenOn()).toBe(false);

    mockDaylight({ screen: vi.fn(() => { throw new Error('bridge down'); }) });
    expect(() => kb.screenOff()).not.toThrow();
    expect(kb.screenOff()).toBe(false);
  });

  it('a throwing launch is contained and returns false', () => {
    mockDaylight({ launch: vi.fn(() => { throw new Error('bridge down'); }) });
    expect(() => kb.launchApp('org.example.app')).not.toThrow();
    expect(kb.launchApp('org.example.app')).toBe(false);
    expect(kb.launchIntent(PKG, ACT)).toBe(false);
  });

  it('onResume listens for daylight:resume once and runs the latest callback', () => {
    mockDaylight();
    const first = vi.fn();
    const second = vi.fn();

    kb.onResume(first);
    kb.onResume(second);

    expect(listeners.filter(([type]) => type === 'daylight:resume')).toHaveLength(1);
    window.dispatchEvent(new CustomEvent('daylight:resume', { detail: { awayMs: 4200, from: 'org.example.app' } }));
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
    expect(log.info).toHaveBeenCalledWith('kiosk-bridge.resume', { awayMs: 4200, from: 'org.example.app' });
  });

  it('scheduleDismissAfterLaunch dismisses on the timer and again on daylight:resume', () => {
    vi.useFakeTimers();
    mockDaylight();
    const dismiss = vi.fn();

    kb.scheduleDismissAfterLaunch(dismiss, 1500);
    vi.advanceTimersByTime(1500);
    expect(dismiss).toHaveBeenCalledTimes(1);
    window.dispatchEvent(new CustomEvent('daylight:resume', { detail: { awayMs: 10, from: 'x' } }));
    expect(dismiss).toHaveBeenCalledTimes(2);
  });

  it('bindBackButton asks for page back mode and maps daylight:back to history.back', () => {
    const daylight = mockDaylight();
    const back = vi.spyOn(window.history, 'back').mockImplementation(() => {});

    kb.bindBackButton();
    kb.bindBackButton();

    expect(daylight.setBackMode.mock.calls).toEqual([['page']]);
    expect(listeners.filter(([type]) => type === 'daylight:back')).toHaveLength(1);
    window.dispatchEvent(new CustomEvent('daylight:back', { detail: {} }));
    expect(back).toHaveBeenCalledTimes(1);
  });

  it('bindBackButton without setBackMode warns, does not listen, and does not throw', () => {
    mockDaylight({ setBackMode: undefined });
    expect(() => kb.bindBackButton()).not.toThrow();
    expect(listeners.filter(([type]) => type === 'daylight:back')).toHaveLength(0);
    expect(warned('kiosk-bridge.bind.unavailable')).toEqual([{ event: 'onBackButton' }]);
  });

  it('logs the bridge as present when it lacks the method a call needs', () => {
    mockDaylight({ launch: undefined });

    expect(kb.isKioskBridgeAvailable()).toBe(true);
    expect(kb.launchApp('org.example.app')).toBe(false);
    expect(kb.startApplication('org.example.app', '.Main')).toBe(false);
    expect(kb.launchAndroidTarget({ action: 'x' })).toBe(false);
    expect(kb.launchIntent(PKG, ACT)).toBe(false);
    expect(kb.screenOff()).toBe(true);

    expect(warned('kiosk-bridge.launch.unavailable')).toEqual([{ packageName: 'org.example.app', bridge: 'present' }]);
    expect(warned('kiosk-bridge.startApplication.unavailable')).toEqual([
      { packageName: 'org.example.app', activityName: '.Main', bridge: 'present' },
    ]);
    expect(warned('kiosk-bridge.launchTarget.unavailable')[0]).toMatchObject({ action: 'x', bridge: 'present' });
    expect(warned('kiosk-bridge.intent.unavailable')).toEqual([{ packageName: PKG, bridge: 'present' }]);
  });

  it('does not accept an object named daylight that has no control method', () => {
    global.daylight = { version: '1.4.0', deviceId: 'x' };
    expect(kb.isKioskBridgeAvailable()).toBe(false);
    expect(kb.screenOff()).toBe(false);
    expect(warned('kiosk-bridge.screenOff.unavailable')).toEqual([{ bridge: 'absent' }]);
  });

  it('survives a daylight object whose property access throws', () => {
    global.daylight = new Proxy({}, { get() { throw new Error('bridge blew up'); } });
    expect(() => kb.isKioskBridgeAvailable()).not.toThrow();
    expect(kb.screenOff()).toBe(false);
    expect(() => kb.bindBackButton()).not.toThrow();
  });
});

describe('kioskBridge restartApp and reboot', () => {
  it('calls daylight.restartApp and daylight.reboot', () => {
    const daylight = mockDaylight();

    expect(kb.canRestartApp()).toBe(true);
    expect(kb.restartApp()).toBe(true);
    expect(kb.reboot()).toBe(true);

    expect(daylight.restartApp).toHaveBeenCalledTimes(1);
    expect(daylight.reboot).toHaveBeenCalledTimes(1);
    expect(log.warn).not.toHaveBeenCalled();
  });

  it('hands a thrown error to onError and still returns false', () => {
    const onError = vi.fn();
    mockDaylight({ reboot: vi.fn(() => { throw new Error('daylight down'); }) });
    expect(kb.reboot({ onError })).toBe(false);
    expect(onError.mock.calls[0][0].message).toBe('daylight down');
  });

  it('reports a reboot the device cannot do', () => {
    mockDaylight({ reboot: vi.fn(() => false) });
    expect(kb.reboot()).toBe(false);
    expect(warned('kiosk-bridge.reboot.rejected')).toEqual([{ bridge: 'present' }]);
  });

  it('logs the bridge as present when it lacks the call', () => {
    mockDaylight({ restartApp: undefined, reboot: undefined });
    expect(kb.canRestartApp()).toBe(false);
    expect(kb.restartApp()).toBe(false);
    expect(kb.reboot()).toBe(false);
    expect(warned('kiosk-bridge.restartApp.unavailable')).toEqual([{ bridge: 'present' }]);
    expect(warned('kiosk-bridge.reboot.unavailable')).toEqual([{ bridge: 'present' }]);
  });

  it('is unavailable with no bridge, and canRestartApp does not warn', () => {
    expect(kb.canRestartApp()).toBe(false);
    expect(log.warn).not.toHaveBeenCalled();
    expect(kb.restartApp()).toBe(false);
    expect(kb.reboot()).toBe(false);
    expect(warned('kiosk-bridge.restartApp.unavailable')).toEqual([{ bridge: 'absent' }]);
    expect(warned('kiosk-bridge.reboot.unavailable')).toEqual([{ bridge: 'absent' }]);
  });

  it('contains a bridge that throws', () => {
    mockDaylight({
      restartApp: vi.fn(() => { throw new Error('bridge down'); }),
      reboot: vi.fn(() => { throw new Error('bridge down'); }),
    });
    expect(() => kb.restartApp()).not.toThrow();
    expect(kb.restartApp()).toBe(false);
    expect(kb.reboot()).toBe(false);
    expect(warned('kiosk-bridge.reboot.failed')).toEqual([{ bridge: 'present', error: 'bridge down' }]);
  });
});

/**
 * A NAME ON `window` IS NOT A CAPABILITY. A `window.daylight` qualifies only
 * when it carries one of the control methods this module calls; the phone
 * build's bridge (pin members only) and a bare object do not.
 */
describe('kioskBridge capability, not presence', () => {
  it('qualifies on each control method and on nothing else', () => {
    for (const name of ['launch', 'screen', 'setBackMode', 'restartApp', 'reboot']) {
      global.daylight = { [name]: vi.fn() };
      expect(kb.isKioskBridgeAvailable()).toBe(true);
    }
    for (const name of ['pinMedia', 'canPinMedia', 'capabilities', 'volume']) {
      global.daylight = { [name]: vi.fn() };
      expect(kb.isKioskBridgeAvailable()).toBe(false);
    }
  });

  it('a method-less bridge degrades every call to false rather than throwing', () => {
    global.daylight = {};
    expect(() => kb.screenOff()).not.toThrow();
    expect(kb.screenOff()).toBe(false);
    expect(kb.launchApp('com.example')).toBe(false);
    expect(() => kb.bindBackButton()).not.toThrow();
    expect(() => kb.onResume(() => {})).not.toThrow();
  });

  it('a bridge with only screen still answers screen calls and does not throw on back binding', () => {
    const screen = vi.fn(() => true);
    global.daylight = { screen };
    expect(kb.screenOff()).toBe(true);
    expect(kb.screenOn()).toBe(true);
    expect(screen.mock.calls).toEqual([[false], [true]]);
    expect(() => kb.bindBackButton()).not.toThrow();
    expect(warned('kiosk-bridge.bind.unavailable')).toEqual([{ event: 'onBackButton' }]);
  });
});

describe('kioskBridge with no bridge', () => {
  it('every call returns safely and says the bridge is absent', () => {
    expect(kb.isKioskBridgeAvailable()).toBe(false);
    expect(kb.launchApp('org.example.app')).toBe(false);
    expect(kb.startApplication('org.example.app', '.Main')).toBe(false);
    expect(kb.launchAndroidTarget({ action: 'x' })).toBe(false);
    expect(kb.launchIntent(PKG, ACT)).toBe(false);
    expect(kb.screenOff()).toBe(false);
    expect(kb.screenOn()).toBe(false);
    expect(() => kb.onResume(() => {})).not.toThrow();
    expect(() => kb.bindBackButton()).not.toThrow();

    expect(warned('kiosk-bridge.launch.unavailable')).toEqual([{ packageName: 'org.example.app', bridge: 'absent' }]);
    expect(warned('kiosk-bridge.startApplication.unavailable')).toEqual([
      { packageName: 'org.example.app', activityName: '.Main', bridge: 'absent' },
    ]);
    expect(warned('kiosk-bridge.launchTarget.unavailable')[0]).toMatchObject({ bridge: 'absent' });
    expect(warned('kiosk-bridge.intent.unavailable')).toEqual([{ packageName: PKG, bridge: 'absent' }]);
    expect(warned('kiosk-bridge.screenOff.unavailable')).toEqual([{ bridge: 'absent' }]);
    expect(warned('kiosk-bridge.screenOn.unavailable')).toEqual([{ bridge: 'absent' }]);
    // Event binding logs nothing off-kiosk, as before: an ordinary browser has
    // no bridge and startup must not warn about that on every page load.
    expect(warned('kiosk-bridge.bind.unavailable')).toEqual([]);
    expect(listeners.filter(([type]) => type.startsWith('daylight:'))).toEqual([]);
  });
});
