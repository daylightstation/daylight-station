import { describe, it, expect } from 'vitest';
import { InMemoryPushDeviceRegistry } from './InMemoryPushDeviceRegistry.mjs';

describe('InMemoryPushDeviceRegistry', () => {
  it('keeps the newest hello for a device', () => {
    const r = new InMemoryPushDeviceRegistry();
    r.recordHello({ username: 'u', deviceId: 'phone', connectionId: 'c1', atMs: 1 });
    r.recordHello({ username: 'u', deviceId: 'phone', connectionId: 'c2', atMs: 2 });
    expect(r.currentFor('u')).toEqual({
      deviceId: 'phone', connectionId: 'c2', lastSeenMs: 2, helloEverySec: 30, freshMs: 75_000, caps: null, economy: false,
    });
    expect(r.devicesFor('u')).toHaveLength(1);
  });
  it('holds two devices for one user, newest hello first', () => {
    const r = new InMemoryPushDeviceRegistry();
    r.recordHello({ username: 'u', deviceId: 'phone', connectionId: 'c1', atMs: 1, helloEverySec: 240 });
    r.recordHello({ username: 'u', deviceId: 'gametab', connectionId: 'c2', atMs: 2 });
    expect(r.devicesFor('u').map(d => d.deviceId)).toEqual(['gametab', 'phone']);
    expect(r.currentFor('u').deviceId).toBe('gametab');
    expect(r.devicesFor('u')[1]).toMatchObject({ helloEverySec: 240, freshMs: 600_000 });
  });
  it('freshness follows the hello interval, at most 900 s', () => {
    const r = new InMemoryPushDeviceRegistry();
    r.recordHello({ username: 'u', deviceId: 'phone', connectionId: 'c1', atMs: 1, helloEverySec: 600 });
    expect(r.currentFor('u').freshMs).toBe(900_000);
  });
  it('keeps a device saving battery fresh for two and a half of its 15 min hellos', () => {
    const r = new InMemoryPushDeviceRegistry();
    r.recordHello({ username: 'u', deviceId: 'phone', connectionId: 'c1', atMs: 1, helloEverySec: 900, economy: true });
    expect(r.currentFor('u').freshMs).toBe(2_250_000);
  });
  it('keeps the caps and economy a hello carried', () => {
    const r = new InMemoryPushDeviceRegistry();
    r.recordHello({ username: 'u', deviceId: 'phone', connectionId: 'c1', atMs: 1, caps: { attentionMax: 'full-screen' }, economy: true });
    expect(r.currentFor('u')).toMatchObject({ caps: { attentionMax: 'full-screen' }, economy: true });
  });
  it('forgetting the current connection does not fall back to a stale one', () => {
    const r = new InMemoryPushDeviceRegistry();
    r.recordHello({ username: 'u', deviceId: 'phone', connectionId: 'c1', atMs: 1 });
    r.recordHello({ username: 'u', deviceId: 'phone', connectionId: 'c2', atMs: 2 });
    r.forget('c2');
    expect(r.currentFor('u')).toBeNull();
  });
  it('forgetting an older connection keeps the current one', () => {
    const r = new InMemoryPushDeviceRegistry();
    r.recordHello({ username: 'u', deviceId: 'phone', connectionId: 'c1', atMs: 1 });
    r.recordHello({ username: 'u', deviceId: 'phone', connectionId: 'c2', atMs: 2 });
    r.forget('c1');
    expect(r.currentFor('u').connectionId).toBe('c2');
  });
  it('forgetting one device keeps the user\'s other device', () => {
    const r = new InMemoryPushDeviceRegistry();
    r.recordHello({ username: 'u', deviceId: 'phone', connectionId: 'c1', atMs: 1 });
    r.recordHello({ username: 'u', deviceId: 'gametab', connectionId: 'c2', atMs: 2 });
    r.forget('c2');
    expect(r.devicesFor('u').map(d => d.deviceId)).toEqual(['phone']);
  });
  it('knows nobody by default', () => {
    const r = new InMemoryPushDeviceRegistry();
    expect(r.currentFor('u')).toBeNull();
    expect(r.devicesFor('u')).toEqual([]);
  });
});
