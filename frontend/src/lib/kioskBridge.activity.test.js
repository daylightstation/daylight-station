import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

// reportActivity: daylight.activity(kind, on), the Android kiosk's page-bridge
// call that keeps an idle window (webview.closeIdleSec) open (kiosk.md).
vi.mock('./logging/Logger.js', () => ({
  default: () => ({ child: () => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }) }),
}));

let kb;
beforeEach(async () => {
  vi.resetModules();
  delete global.daylight;
  kb = await import('./kioskBridge.js');
});
afterEach(() => { delete global.daylight; });

describe('reportActivity', () => {
  it('passes the kind and on/off to daylight.activity and answers what it answered', () => {
    global.daylight = { activity: vi.fn(() => true) };
    expect(kb.reportActivity('command')).toBe(true);
    expect(kb.reportActivity('move', true)).toBe(true);
    expect(kb.reportActivity('move', false)).toBe(true);
    expect(kb.reportActivity('media', true)).toBe(true);
    expect(global.daylight.activity.mock.calls).toEqual([
      ['command', true], ['move', true], ['move', false], ['media', true],
    ]);
  });

  it('answers false and does nothing without the bridge, or on a bridge without activity', () => {
    expect(() => kb.reportActivity('command')).not.toThrow();
    expect(kb.reportActivity('command')).toBe(false);
    global.daylight = { launch: vi.fn() };
    expect(kb.reportActivity('move', true)).toBe(false);
  });

  it('contains a throwing bridge, a refusal, and a kind the app does not know', () => {
    global.daylight = { activity: vi.fn(() => { throw new Error('bridge gone'); }) };
    expect(kb.reportActivity('command')).toBe(false);
    global.daylight = { activity: vi.fn(() => false) };
    expect(kb.reportActivity('media')).toBe(false);
    expect(kb.reportActivity('typing')).toBe(false);
    expect(global.daylight.activity).toHaveBeenCalledTimes(1);
  });
});
