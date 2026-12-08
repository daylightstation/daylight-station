import { describe, it, expect, vi } from 'vitest';
import { attachAndroidPushBusListener } from './AndroidPushBusListener.mjs';
import { InMemoryPushDeviceRegistry } from './InMemoryPushDeviceRegistry.mjs';
import { InboxTokenPushDeviceAuth } from './InboxTokenPushDeviceAuth.mjs';

const TOKEN = 'tok-listener-0123456789-secret';
const allow = { allowHello: async () => ({ ok: true }), forgetConnection: vi.fn() };

function fakeBus() {
  const msg = [], disc = [], sent = [];
  return {
    sent,
    onClientMessage: cb => msg.push(cb),
    onClientDisconnection: cb => disc.push(cb),
    sendToClient: (id, m) => sent.push([id, m]),
    message: (id, m) => Promise.all(msg.map(cb => cb(id, m))),
    disconnect: id => disc.forEach(cb => cb(id)),
  };
}
const spyLogger = () => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() });

describe('attachAndroidPushBusListener', () => {
  it('records a push.hello and forgets the connection when it closes', async () => {
    const bus = fakeBus(), registry = new InMemoryPushDeviceRegistry(), logger = spyLogger();
    attachAndroidPushBusListener({ eventBus: bus, registry, clock: { now: () => new Date(5000) }, deviceAuth: allow, logger });
    await bus.message('c1', { type: 'push.hello', username: 'u', deviceId: 'phone' });
    expect(registry.currentFor('u')).toMatchObject({ deviceId: 'phone', connectionId: 'c1', lastSeenMs: 5000, helloEverySec: 30 });
    expect(logger.info).toHaveBeenCalledWith('notification.android.connected', expect.objectContaining({ username: 'u', deviceId: 'phone', connectionId: 'c1' }));
    await bus.message('c1', { type: 'push.hello', username: 'u', deviceId: 'phone' });
    expect(logger.info).toHaveBeenCalledTimes(1);
    bus.disconnect('c1');
    expect(registry.currentFor('u')).toBeNull();
    expect(allow.forgetConnection).toHaveBeenCalledWith('c1');
  });
  it('passes helloEverySec, caps and economy to the registry', async () => {
    const bus = fakeBus(), registry = new InMemoryPushDeviceRegistry();
    attachAndroidPushBusListener({ eventBus: bus, registry, clock: { now: () => new Date(1) }, deviceAuth: allow });
    await bus.message('c1', { type: 'push.hello', username: 'u', deviceId: 'phone', helloEverySec: 240,
      caps: { attentionMax: 'full-screen', fullScreen: true, nested: { no: 1 } }, economy: true });
    expect(registry.currentFor('u')).toMatchObject({ helloEverySec: 240, freshMs: 600_000, economy: true,
      caps: { attentionMax: 'full-screen', fullScreen: true } });
    expect(registry.currentFor('u').caps.nested).toBeUndefined();
  });
  it('ignores a hello without a username and other messages', async () => {
    const bus = fakeBus(), registry = new InMemoryPushDeviceRegistry();
    attachAndroidPushBusListener({ eventBus: bus, registry, clock: { now: () => new Date(1) }, deviceAuth: allow });
    await bus.message('c1', { type: 'push.hello', deviceId: 'phone' });
    await bus.message('c1', { type: 'other', username: 'u' });
    expect(registry.currentFor('u')).toBeNull();
  });
});

describe('attachAndroidPushBusListener device auth', () => {
  it('ignores a hello the device auth refuses', async () => {
    const bus = fakeBus(), registry = new InMemoryPushDeviceRegistry();
    attachAndroidPushBusListener({ eventBus: bus, registry, clock: { now: () => new Date(1) }, deviceAuth: { allowHello: async () => ({ ok: false, reason: 'x' }) } });
    await bus.message('c1', { type: 'push.hello', username: 'u', deviceId: 'phone' });
    expect(registry.currentFor('u')).toBeNull();
    expect(bus.sent).toEqual([]);
  });
  it('sends a refusal\'s challenge back as push.challenge', async () => {
    const bus = fakeBus(), registry = new InMemoryPushDeviceRegistry();
    const challenge = { id: 'c-1', nonce: 'n'.repeat(43), expiresAt: '2026-12-08T18:02:00.000Z' };
    attachAndroidPushBusListener({ eventBus: bus, registry, clock: { now: () => new Date(1) }, deviceAuth: { allowHello: async () => ({ ok: false, reason: 'proof_required', challenge }) } });
    await bus.message('c1', { type: 'push.hello', username: 'u', deviceId: 'phone' });
    expect(bus.sent).toEqual([['c1', { type: 'push.challenge', ...challenge }]]);
    expect(registry.currentFor('u')).toBeNull();
  });
  it('refuses every hello without a device auth, and one whose check throws', async () => {
    const bus = fakeBus(), registry = new InMemoryPushDeviceRegistry();
    attachAndroidPushBusListener({ eventBus: bus, registry, clock: { now: () => new Date(1) } });
    await bus.message('c1', { type: 'push.hello', username: 'u', deviceId: 'phone' });
    expect(registry.currentFor('u')).toBeNull();
    const bus2 = fakeBus(), logger = spyLogger();
    attachAndroidPushBusListener({ eventBus: bus2, registry, clock: { now: () => new Date(1) }, deviceAuth: { allowHello: async () => { throw new Error('store down'); } }, logger });
    await bus2.message('c1', { type: 'push.hello', username: 'u', deviceId: 'phone' });
    expect(registry.currentFor('u')).toBeNull();
    expect(logger.error).toHaveBeenCalledWith('notification.android.hello-check-failed', expect.anything());
  });
  it('does not record a connection that closed while its hello was checked', async () => {
    const bus = fakeBus(), registry = new InMemoryPushDeviceRegistry();
    let release;
    const gate = new Promise((resolve) => { release = resolve; });
    const forgetConnection = vi.fn();
    attachAndroidPushBusListener({ eventBus: bus, registry, clock: { now: () => new Date(1) }, deviceAuth: { allowHello: async () => { await gate; return { ok: true }; }, forgetConnection } });
    const pending = bus.message('c1', { type: 'push.hello', username: 'u', deviceId: 'phone' });
    bus.disconnect('c1');
    release();
    await pending;
    expect(registry.currentFor('u')).toBeNull();
    expect(forgetConnection).toHaveBeenCalledTimes(2);
  });
  it('never logs the token, accepted or refused', async () => {
    const bus = fakeBus(), registry = new InMemoryPushDeviceRegistry(), logger = spyLogger();
    const deviceAuth = new InboxTokenPushDeviceAuth({ checkToken: (_d, t) => (t === TOKEN ? true : 'wrong_token'), ownerOf: () => 'u', logger });
    attachAndroidPushBusListener({ eventBus: bus, registry, clock: { now: () => new Date(1) }, deviceAuth, logger });
    await bus.message('c1', { type: 'push.hello', username: 'u', deviceId: 'phone', token: TOKEN });
    await bus.message('c1', { type: 'push.hello', username: 'u', deviceId: 'phone', token: TOKEN });
    await bus.message('c2', { type: 'push.hello', username: 'u', deviceId: 'phone', token: `${TOKEN}x` });
    await bus.message('c3', { type: 'push.hello', username: 'other', deviceId: 'phone', token: TOKEN });
    expect(registry.currentFor('u').connectionId).toBe('c1');
    const all = JSON.stringify(Object.values(logger).flatMap(fn => fn.mock.calls));
    expect(all).not.toContain(TOKEN);
    expect(logger.warn).toHaveBeenCalledWith('notification.android.hello-refused', expect.anything());
  });
});
