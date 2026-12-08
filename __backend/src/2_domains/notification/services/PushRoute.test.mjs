import { describe, it, expect } from 'vitest';
import { choosePushTransport, helloFreshMs, isFreshDevice, normalizeHelloEverySec } from './PushRoute.mjs';

const nowMs = 1_000_000;
describe('helloFreshMs', () => {
  it('is two and a half hello intervals', () => {
    expect(helloFreshMs(30)).toBe(75_000);
    expect(helloFreshMs(240)).toBe(600_000);
  });
  it('is at most 900 s', () => {
    expect(helloFreshMs(600)).toBe(900_000);
  });
  it('is two and a half intervals of a phone saving battery, at most 2250 s', () => {
    expect(helloFreshMs(900, { economy: true })).toBe(2_250_000);
    expect(helloFreshMs(240, { economy: true })).toBe(600_000);
    expect(helloFreshMs(900, { economy: false })).toBe(900_000);
  });
  it('reads a missing or invalid interval as 30 s, and clamps to 5..900', () => {
    expect(normalizeHelloEverySec(undefined)).toBe(30);
    expect(normalizeHelloEverySec('60')).toBe(30);
    expect(normalizeHelloEverySec(Number.NaN)).toBe(30);
    expect(normalizeHelloEverySec(1)).toBe(5);
    expect(normalizeHelloEverySec(5000)).toBe(900);
    expect(helloFreshMs(undefined)).toBe(75_000);
  });
});

describe('isFreshDevice', () => {
  it('follows the device\'s own freshness', () => {
    const bg = { connectionId: 'c1', lastSeenMs: nowMs - 500_000, freshMs: 600_000 };
    expect(isFreshDevice(bg, nowMs)).toBe(true);
    expect(isFreshDevice({ ...bg, freshMs: 75_000 }, nowMs)).toBe(false);
  });
  it('is not fresh without a connection', () => {
    expect(isFreshDevice({ connectionId: null, lastSeenMs: nowMs, freshMs: 75_000 }, nowMs)).toBe(false);
  });
});

describe('choosePushTransport', () => {
  it('uses Home Assistant when no device is known', () => {
    expect(choosePushTransport({ devices: [], nowMs })).toBe('ha');
    expect(choosePushTransport({ nowMs })).toBe('ha');
  });
  it('uses the Android app when any device is fresh', () => {
    const stale = { connectionId: 'c1', lastSeenMs: nowMs - 80_000, freshMs: 75_000 };
    const fresh = { connectionId: 'c2', lastSeenMs: nowMs - 70_000, freshMs: 75_000 };
    expect(choosePushTransport({ devices: [stale], nowMs })).toBe('ha');
    expect(choosePushTransport({ devices: [stale, fresh], nowMs })).toBe('android');
  });
  it('uses Home Assistant for a push that carries answerable actions, even with a fresh device', () => {
    expect(choosePushTransport({ devices: [{ connectionId: 'c1', lastSeenMs: nowMs, freshMs: 75_000 }], nowMs, answerable: true })).toBe('ha');
  });
});
