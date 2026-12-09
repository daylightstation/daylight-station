import { describe, it, expect, vi } from 'vitest';
import {
  AndroidAppPushAdapter, ANDROID_ACK_TIMEOUT_MS, ANDROID_BACKGROUND_ACK_TIMEOUT_MS, toAndroidWire,
} from './AndroidAppPushAdapter.mjs';
import { InMemoryPushDeviceRegistry } from './InMemoryPushDeviceRegistry.mjs';
import { NotificationIntent } from '#domains/notification/entities/NotificationIntent.mjs';

const NOW = 1_000_000;
const clock = { now: () => new Date(NOW) };

/** acks: { connectionId: { delayMs, rendered, requested, reason } } — answer from that connection. */
function fakeBus({ acks = {}, closed = [] } = {}) {
  const handlers = [], sent = [];
  return {
    sent,
    onClientMessage: cb => handlers.push(cb),
    ack: (connectionId, message) => handlers.forEach(h => h(connectionId, message)),
    sendToClient(connectionId, message) {
      sent.push({ connectionId, message });
      if (closed.includes(connectionId)) return false;
      const a = acks[connectionId];
      if (a && message.type === 'push.notification') {
        setTimeout(() => handlers.forEach(h => h(a.from || connectionId, { type: 'push.ack', id: message.notification.id, ...a })), a.delayMs || 0);
      }
      return true;
    },
  };
}

const intent = (recipient = { username: 'u' }) => new NotificationIntent({
  id: 'n1', title: 'Approval needed', body: 'Garage kiosk', category: 'approval', urgency: 'high',
  recipient,
  presentation: { tag: 'donow-1', importance: 'high', imageUrl: '/api/v1/img/x.png' },
  actions: [{ id: 'DONOW_APPROVE_1', label: 'Approve', requiresUnlock: true }, { label: 'legacy', action: 'open' }],
  createdAt: '2026-11-21T00:00:00.000Z',
});
const spyLogger = () => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() });

function setup({ devices = [{ deviceId: 'phone', connectionId: 'c1' }], bus = {}, logger, ackTimeoutMs = 30, backgroundAckTimeoutMs = 60 } = {}) {
  const registry = new InMemoryPushDeviceRegistry();
  for (const d of devices) registry.recordHello({ username: 'u', atMs: NOW - 1000, ...d });
  const eventBus = fakeBus(bus);
  return { registry, eventBus, adapter: new AndroidAppPushAdapter({ eventBus, registry, clock, ackTimeoutMs, backgroundAckTimeoutMs, logger }) };
}

describe('AndroidAppPushAdapter', () => {
  it('waits four seconds for an ack, ten for a device in the background', () => {
    expect(ANDROID_ACK_TIMEOUT_MS).toBe(4000);
    expect(ANDROID_BACKGROUND_ACK_TIMEOUT_MS).toBe(10_000);
  });
  it('is the push-android channel', () => {
    expect(setup().adapter.channel).toBe('push-android');
  });
  it('does not send when no device is connected', async () => {
    const { eventBus, adapter } = setup({ devices: [] });
    expect(await adapter.send(intent())).toEqual({ delivered: false, error: 'phone not connected' });
    expect(eventBus.sent).toHaveLength(0);
  });
  it('is delivered when the device acks from its own connection', async () => {
    const { eventBus, adapter } = setup({ bus: { acks: { c1: {} } } });
    expect(await adapter.send(intent())).toEqual({ delivered: true, channelId: 'android-phone' });
    const wire = eventBus.sent[0];
    expect(wire.connectionId).toBe('c1');
    expect(wire.message.type).toBe('push.notification');
    expect(wire.message.notification.presentation.imageUrl).toBe('/api/v1/img/x.png');
    expect(wire.message.notification.actions).toEqual([]);
  });
  it('does not accept an ack from another connection, and cancels on timeout', async () => {
    const { eventBus, adapter } = setup({ bus: { acks: { c1: { from: 'c9' } } } });
    expect(await adapter.send(intent())).toEqual({ delivered: false, error: 'ack timeout' });
    expect(eventBus.sent.at(-1)).toEqual({ connectionId: 'c1', message: { type: 'push.cancel', id: 'n1' } });
  });
  it('ignores an ack that arrives after the timeout', async () => {
    const { adapter } = setup({ bus: { acks: { c1: { delayMs: 80 } } } });
    expect((await adapter.send(intent())).delivered).toBe(false);
    await new Promise(r => setTimeout(r, 100));
  });
  it('is not delivered when the bus cannot reach the connection', async () => {
    const { adapter } = setup({ bus: { closed: ['c1'] } });
    expect(await adapter.send(intent())).toEqual({ delivered: false, error: 'ack timeout' });
  });
  it('skips a stale device', async () => {
    const { eventBus, adapter } = setup({
      devices: [{ deviceId: 'phone', connectionId: 'c1' }, { deviceId: 'gametab', connectionId: 'c2', atMs: NOW - 200_000 }],
      bus: { acks: { c1: {} } },
    });
    expect((await adapter.send(intent())).delivered).toBe(true);
    expect(eventBus.sent.map(s => s.connectionId)).toEqual(['c1']);
  });
  it('sends to every fresh device of the user; an ack from either delivers', async () => {
    const { eventBus, adapter } = setup({
      devices: [{ deviceId: 'phone', connectionId: 'c1' }, { deviceId: 'gametab', connectionId: 'c2' }],
      bus: { acks: { c2: {} } },
    });
    expect(await adapter.send(intent())).toEqual({ delivered: true, channelId: 'android-gametab' });
    expect(eventBus.sent.filter(s => s.message.type === 'push.notification').map(s => s.connectionId).sort()).toEqual(['c1', 'c2']);
    await new Promise(r => setTimeout(r, 50));
    expect(eventBus.sent.filter(s => s.message.type === 'push.cancel')).toEqual([]);
  });
  it('targets recipient.deviceId only when set', async () => {
    const { eventBus, adapter } = setup({
      devices: [{ deviceId: 'phone', connectionId: 'c1' }, { deviceId: 'gametab', connectionId: 'c2' }],
      bus: { acks: { c1: {} } },
    });
    expect((await adapter.send(intent({ username: 'u', deviceId: 'phone' }))).delivered).toBe(true);
    expect(eventBus.sent.map(s => s.connectionId)).toEqual(['c1']);
  });
  it('gives a device in the background the longer ack timeout', async () => {
    const { adapter } = setup({
      devices: [{ deviceId: 'phone', connectionId: 'c1', helloEverySec: 240 }],
      bus: { acks: { c1: { delayMs: 45 } } },
    });
    expect((await adapter.send(intent())).delivered).toBe(true);
  });
  it('gives a device in the foreground the short ack timeout', async () => {
    const { adapter } = setup({ bus: { acks: { c1: { delayMs: 45 } } } });
    expect((await adapter.send(intent())).delivered).toBe(false);
    await new Promise(r => setTimeout(r, 30));
  });
  it('gives a device saving battery the short ack timeout for an ordinary push, so the fallback takes it', async () => {
    const logger = spyLogger();
    const { eventBus, adapter } = setup({
      logger,
      devices: [{ deviceId: 'phone', connectionId: 'c1', helloEverySec: 900, economy: true }],
      bus: { acks: { c1: { delayMs: 45 } } },
    });
    const plain = new NotificationIntent({ id: 'n2', title: 'Laundry', body: 'Done', category: 'household_alert', urgency: 'normal', recipient: { username: 'u' } });
    expect((await adapter.send(plain))).toEqual({ delivered: false, error: 'ack timeout' });
    expect(eventBus.sent.map(s => s.message.type)).toEqual(['push.notification', 'push.cancel']);
    expect(logger.warn).toHaveBeenCalledWith('notification.android.ack-timeout', expect.objectContaining({ timeoutMs: 30, economy: ['phone'] }));
    await new Promise(r => setTimeout(r, 30));
  });
  it('waits the long timeout on a device saving battery for a critical push or an approval card', async () => {
    const devices = [{ deviceId: 'phone', connectionId: 'c1', helloEverySec: 900, economy: true }];
    const critical = new NotificationIntent({
      id: 'n3', title: 'Smoke', body: 'Kitchen', category: 'household_alert', urgency: 'normal', recipient: { username: 'u' }, attention: { level: 'full-screen', critical: true },
    });
    expect((await setup({ devices, bus: { acks: { c1: { delayMs: 45 } } } }).adapter.send(critical)).delivered).toBe(true);
    expect((await setup({ devices, bus: { acks: { c1: { delayMs: 45 } } } }).adapter.send(intent())).delivered).toBe(true);
  });
  it('logs what the device rendered', async () => {
    const logger = spyLogger();
    const { adapter } = setup({ logger, bus: { acks: { c1: { rendered: 'heads-up', requested: 'full-screen', reason: 'fsi_not_granted' } } } });
    await adapter.send(intent());
    expect(logger.info).toHaveBeenCalledWith('notification.android.rendered',
      { id: 'n1', deviceId: 'phone', rendered: 'heads-up', requested: 'full-screen', reason: 'fsi_not_granted' });
  });
  it('logs no rendered field the device made up', async () => {
    const logger = spyLogger();
    const { adapter } = setup({ logger, bus: { acks: { c1: { rendered: '<script>', reason: 'x'.repeat(100) } } } });
    await adapter.send(intent());
    expect(logger.info).toHaveBeenCalledWith('notification.android.rendered', expect.objectContaining({ rendered: null, reason: null }));
  });
});

describe('AndroidAppPushAdapter.dismiss', () => {
  it('sends push.dismiss by tag to each connected device of the user', () => {
    const { eventBus, adapter } = setup({ devices: [{ deviceId: 'phone', connectionId: 'c1' }, { deviceId: 'gametab', connectionId: 'c2' }] });
    expect(adapter.dismiss({ username: 'u', tag: 'approval-7' }).sort()).toEqual(['gametab', 'phone']);
    expect(eventBus.sent.map(s => s.message)).toEqual([{ type: 'push.dismiss', tag: 'approval-7' }, { type: 'push.dismiss', tag: 'approval-7' }]);
  });
  it('sends to one device when named, and nothing without a tag', () => {
    const { eventBus, adapter } = setup({ devices: [{ deviceId: 'phone', connectionId: 'c1' }, { deviceId: 'gametab', connectionId: 'c2' }] });
    expect(adapter.dismiss({ username: 'u', tag: 't', deviceId: 'phone' })).toEqual(['phone']);
    expect(adapter.dismiss({ username: 'u', tag: '' })).toEqual([]);
    expect(eventBus.sent.map(s => s.connectionId)).toEqual(['c1']);
  });
});

describe('toAndroidWire', () => {
  it('carries no button or reply action outside an approval card', () => {
    const i = new NotificationIntent({ id: 'n', title: 'T', body: 'B', category: 'school', urgency: 'normal',
      actions: [{ id: 'A', label: 'Approve' }, { id: 'R', label: 'Reply', kind: 'reply' }, { id: 'O', label: 'Open', kind: 'open', deepLink: '/school' }] });
    expect(toAndroidWire(i).actions.map(a => a.id)).toEqual(['O']);
  });
  it('carries the attention, defaulted from importance', () => {
    const plain = new NotificationIntent({ id: 'n', title: 'T', body: 'B', category: 'school', urgency: 'normal' });
    expect(toAndroidWire(plain).attention).toEqual({ level: 'passive', vibration: 'none', sound: 'default', timeoutSec: 0, critical: false });
    expect(toAndroidWire(intent()).attention.level).toBe('heads-up');
  });
  it('carries a full-screen attention and its view', () => {
    const i = new NotificationIntent({ id: 'n', title: 'Your ride is here', body: 'Blue Prius', category: 'household_alert', urgency: 'high',
      attention: { level: 'full-screen', vibration: 'car-here', timeoutSec: 120 },
      view: { blocks: [{ type: 'title', text: 'Your ride is here' }, { type: 'countdown', until: '2026-12-07T18:05:00-08:00', label: 'Waits until' }, { type: 'actions' }] } });
    const w = toAndroidWire(i);
    expect(w.attention).toEqual({ level: 'full-screen', vibration: 'car-here', sound: 'default', timeoutSec: 120, critical: false });
    expect(w.view).toEqual({ blocks: [{ type: 'title', text: 'Your ride is here' }, { type: 'countdown', until: '2026-12-07T18:05:00-08:00', label: 'Waits until' }, { type: 'actions' }], deepLink: null });
  });
  it('sends no view when the producer gave none', () => {
    expect(toAndroidWire(intent()).view).toBeNull();
  });
  it('carries what the push does in the car: held unless the producer says speak', () => {
    expect(toAndroidWire(intent()).car).toEqual({ mode: 'hold', spoken: null });
    const i = new NotificationIntent({ id: 'n', title: 'Garage open', body: 'Open 20 min', category: 'household_alert', urgency: 'high',
      car: { mode: 'speak', spoken: 'The garage door has been open for twenty minutes.' } });
    expect(toAndroidWire(i).car).toEqual({ mode: 'speak', spoken: 'The garage door has been open for twenty minutes.' });
  });
});

describe('AndroidAppPushAdapter car replies', () => {
  const spoken = (id = 'c1') => new NotificationIntent({ id, title: 'Garage open', body: 'Open 20 min', category: 'household_alert', urgency: 'high',
    recipient: { username: 'u' }, car: { mode: 'speak', spoken: 'The garage door has been open for twenty minutes.' } });

  it('gives each phone its own reply nonce on a spoken message, and remembers what it said', async () => {
    const registry = new InMemoryPushDeviceRegistry();
    registry.recordHello({ username: 'u', deviceId: 'phone', connectionId: 'c1', atMs: NOW - 1000 });
    registry.recordHello({ username: 'u', deviceId: 'tablet', connectionId: 'c2', atMs: NOW - 1000 });
    const eventBus = fakeBus({ acks: { c1: {} } });
    const issue = vi.fn(({ deviceId, subject }) => ({ id: `ch-${deviceId}`, nonce: `nonce-${deviceId}`, expiresAt: '2026-12-08T20:15:00.000Z', subject }));
    const adapter = new AndroidAppPushAdapter({ eventBus, registry, clock, ackTimeoutMs: 30, issueReplyChallenge: issue });
    await adapter.send(spoken('m1'));
    const byConnection = Object.fromEntries(eventBus.sent.map(s => [s.connectionId, s.message.notification.car]));
    expect(byConnection.c1.reply).toEqual({ nonceId: 'ch-phone', nonce: 'nonce-phone', expiresAt: '2026-12-08T20:15:00.000Z' });
    expect(byConnection.c2.reply.nonceId).toBe('ch-tablet');
    expect(issue).toHaveBeenCalledWith({ deviceId: 'phone', subject: 'm1' });
    expect(adapter.carMessageText('m1')).toBe('The garage door has been open for twenty minutes.');
  });

  it('issues nothing for a held push, or without an issuer', async () => {
    const issue = vi.fn();
    const { eventBus, adapter } = setup({ bus: { acks: { c1: {} } } });
    await adapter.send(spoken('m2'));
    expect(eventBus.sent[0].message.notification.car).toEqual({ mode: 'speak', spoken: 'The garage door has been open for twenty minutes.' });
    const registry = new InMemoryPushDeviceRegistry();
    registry.recordHello({ username: 'u', deviceId: 'phone', connectionId: 'c1', atMs: NOW - 1000 });
    const bus2 = fakeBus({ acks: { c1: {} } });
    await new AndroidAppPushAdapter({ eventBus: bus2, registry, clock, ackTimeoutMs: 30, issueReplyChallenge: issue }).send(intent());
    expect(issue).not.toHaveBeenCalled();
  });
});

describe('AndroidAppPushAdapter reconnect during the ack wait', () => {
  it('also cancels on the device\'s newest connection when the old one went away', async () => {
    const registry = new InMemoryPushDeviceRegistry();
    registry.recordHello({ username: 'u', deviceId: 'phone', connectionId: 'c1', atMs: NOW });
    const sent = [];
    const eventBus = { onClientMessage: () => {}, sendToClient: (id, m) => { sent.push({ id, m }); if (m.type === 'push.notification') registry.recordHello({ username: 'u', deviceId: 'phone', connectionId: 'c2', atMs: NOW }); return true; } };
    const adapter = new AndroidAppPushAdapter({ eventBus, registry, clock, ackTimeoutMs: 20 });
    await adapter.send(intent());
    expect(sent.filter(s => s.m.type === 'push.cancel').map(s => s.id)).toEqual(['c1', 'c2']);
  });
});

describe('AndroidAppPushAdapter logs', () => {
  it('never logs a token a device sent along', async () => {
    const logger = spyLogger();
    const { eventBus, adapter } = setup({ logger, bus: { acks: { c1: { token: 'tok-secret-ack-0123456789' } } } });
    await adapter.send(intent());
    eventBus.ack('c1', { type: 'push.ack', id: 'zz', token: 'tok-secret-ack-0123456789' });
    adapter.dismiss({ username: 'u', tag: 't' });
    expect(JSON.stringify(Object.values(logger).flatMap(fn => fn.mock.calls))).not.toContain('tok-secret');
  });
});
