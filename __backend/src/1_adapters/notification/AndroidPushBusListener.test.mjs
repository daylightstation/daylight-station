import { describe, it, expect, vi } from 'vitest';
import { attachAndroidPushBusListener } from './AndroidPushBusListener.mjs';
import { InMemoryPushDeviceRegistry } from './InMemoryPushDeviceRegistry.mjs';
import { InboxTokenPushDeviceAuth } from './InboxTokenPushDeviceAuth.mjs';

const TOKEN = 'tok-listener-0123456789-secret';
const allow = { allowHello: () => true };

function fakeBus() {
  const msg = [], disc = [];
  return {
    onClientMessage: cb => msg.push(cb),
    onClientDisconnection: cb => disc.push(cb),
    message: (id, m) => msg.forEach(cb => cb(id, m)),
    disconnect: id => disc.forEach(cb => cb(id)),
  };
}
const spyLogger = () => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() });

describe('attachAndroidPushBusListener', () => {
  it('records a push.hello and forgets the connection when it closes', () => {
    const bus = fakeBus(), registry = new InMemoryPushDeviceRegistry(), logger = spyLogger();
    attachAndroidPushBusListener({ eventBus: bus, registry, clock: { now: () => new Date(5000) }, deviceAuth: allow, logger });
    bus.message('c1', { type: 'push.hello', username: 'u', deviceId: 'phone' });
    expect(registry.currentFor('u')).toMatchObject({ deviceId: 'phone', connectionId: 'c1', lastSeenMs: 5000, helloEverySec: 30 });
    expect(logger.info).toHaveBeenCalledWith('notification.android.connected', expect.objectContaining({ username: 'u', deviceId: 'phone', connectionId: 'c1' }));
    bus.message('c1', { type: 'push.hello', username: 'u', deviceId: 'phone' });
    expect(logger.info).toHaveBeenCalledTimes(1);
    bus.disconnect('c1');
    expect(registry.currentFor('u')).toBeNull();
  });
  it('passes helloEverySec, caps and economy to the registry', () => {
    const bus = fakeBus(), registry = new InMemoryPushDeviceRegistry();
    attachAndroidPushBusListener({ eventBus: bus, registry, clock: { now: () => new Date(1) }, deviceAuth: allow });
    bus.message('c1', { type: 'push.hello', username: 'u', deviceId: 'phone', helloEverySec: 240,
      caps: { attentionMax: 'full-screen', fullScreen: true, nested: { no: 1 } }, economy: true });
    expect(registry.currentFor('u')).toMatchObject({ helloEverySec: 240, freshMs: 600_000, economy: true,
      caps: { attentionMax: 'full-screen', fullScreen: true } });
    expect(registry.currentFor('u').caps.nested).toBeUndefined();
  });
  it('ignores a hello without a username and other messages', () => {
    const bus = fakeBus(), registry = new InMemoryPushDeviceRegistry();
    attachAndroidPushBusListener({ eventBus: bus, registry, clock: { now: () => new Date(1) }, deviceAuth: allow });
    bus.message('c1', { type: 'push.hello', deviceId: 'phone' });
    bus.message('c1', { type: 'other', username: 'u' });
    expect(registry.currentFor('u')).toBeNull();
  });
});

describe('attachAndroidPushBusListener device auth', () => {
  it('ignores a hello the device auth refuses', () => {
    const bus = fakeBus(), registry = new InMemoryPushDeviceRegistry();
    attachAndroidPushBusListener({ eventBus: bus, registry, clock: { now: () => new Date(1) }, deviceAuth: { allowHello: () => false } });
    bus.message('c1', { type: 'push.hello', username: 'u', deviceId: 'phone' });
    expect(registry.currentFor('u')).toBeNull();
  });
  it('refuses every hello without a device auth', () => {
    const bus = fakeBus(), registry = new InMemoryPushDeviceRegistry();
    attachAndroidPushBusListener({ eventBus: bus, registry, clock: { now: () => new Date(1) } });
    bus.message('c1', { type: 'push.hello', username: 'u', deviceId: 'phone' });
    expect(registry.currentFor('u')).toBeNull();
  });
  it('never logs the token, accepted or refused', () => {
    const bus = fakeBus(), registry = new InMemoryPushDeviceRegistry(), logger = spyLogger();
    const deviceAuth = new InboxTokenPushDeviceAuth({ checkToken: (_d, t) => (t === TOKEN ? true : 'wrong_token'), ownerOf: () => 'u', logger });
    attachAndroidPushBusListener({ eventBus: bus, registry, clock: { now: () => new Date(1) }, deviceAuth, logger });
    bus.message('c1', { type: 'push.hello', username: 'u', deviceId: 'phone', token: TOKEN });
    bus.message('c1', { type: 'push.hello', username: 'u', deviceId: 'phone', token: TOKEN });
    bus.message('c2', { type: 'push.hello', username: 'u', deviceId: 'phone', token: `${TOKEN}x` });
    bus.message('c3', { type: 'push.hello', username: 'other', deviceId: 'phone', token: TOKEN });
    expect(registry.currentFor('u').connectionId).toBe('c1');
    const all = JSON.stringify(Object.values(logger).flatMap(fn => fn.mock.calls));
    expect(all).not.toContain(TOKEN);
    expect(logger.warn).toHaveBeenCalledWith('notification.android.hello-refused', expect.anything());
  });
});
