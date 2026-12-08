import { describe, it, expect, vi } from 'vitest';
import { AndroidAppPushAdapter, toAndroidWire } from './AndroidAppPushAdapter.mjs';
import { InMemoryPushDeviceRegistry } from './InMemoryPushDeviceRegistry.mjs';
import { NotificationIntent } from '#domains/notification/entities/NotificationIntent.mjs';
import { NotificationService } from '#apps/notification/NotificationService.mjs';
import { NotificationPreference } from '#domains/notification/entities/NotificationPreference.mjs';

const prompt = (over = {}) => ({
  requestId: 'apr-0123456789abcdef', tier: 'low', nonceId: 'c-abc', nonce: 'n'.repeat(43), requiresUnlock: true,
  defaultTerms: { minutes: 15 }, presets: [{ id: '15m', label: '15 min', terms: { minutes: 15 } }],
  custom: ['minutes', 'until'], minutes: { min: 5, max: 60 }, item: { contentId: 'piano-game:skyline', label: 'Skyline' },
  denyMessage: 'optional', expiresAt: '2026-12-08T18:20:00.000Z', ...over,
});
const actions = [
  { id: 'APPROVAL_apr-0123456789abcdef_APPROVE', kind: 'button', label: 'Approve', requiresUnlock: true },
  { id: 'APPROVAL_apr-0123456789abcdef_P_15m', kind: 'button', label: '15 min', requiresUnlock: true },
  { id: 'APPROVAL_apr-0123456789abcdef_DENY', kind: 'reply', label: 'Deny', destructive: true, replyPlaceholder: 'Message (optional)' },
];
const card = (over = {}) => new NotificationIntent({
  id: 'n1', title: 'Approval request', body: 'A learner is asking to play piano games', category: 'approval', urgency: 'critical',
  recipient: { username: 'u', deviceId: 'phone' }, actions, approval: prompt(), ...over,
});

describe('approval cards on the Android wire', () => {
  it('carries button and reply actions and the approval block on an approval card', () => {
    const wire = toAndroidWire(card());
    expect(wire.actions.map(a => [a.id, a.kind])).toEqual(actions.map(a => [a.id, a.kind]));
    expect(wire.approval).toEqual(prompt());
  });

  it('keeps the open-only rule for an approval without a prompt and for every other category', () => {
    const plain = new NotificationIntent({ id: 'n', title: 'T', body: 'B', category: 'approval', urgency: 'high', actions });
    expect(toAndroidWire(plain).actions).toEqual([]);
    expect(toAndroidWire(plain).approval).toBeNull();
  });

  it('refuses a prompt off an approval card or without one device', () => {
    expect(() => card({ category: 'school' })).toThrow(/approval prompt/);
    expect(() => card({ recipient: { username: 'u' } })).toThrow(/approval prompt/);
    expect(() => card({ approval: prompt({ tier: 'medium' }) })).toThrow(/tier/);
    expect(() => card({ approval: prompt({ requestId: 'apr_1' }) })).toThrow(/requestId/);
    expect(() => card({ approval: prompt({ nonce: 'short' }) })).toThrow(/nonce/);
    expect(() => card({ approval: prompt({ custom: ['minutes'], minutes: null }) })).toThrow(/minutes/);
  });

  it('sends a card only to the device it names', async () => {
    const registry = new InMemoryPushDeviceRegistry();
    registry.recordHello({ username: 'u', deviceId: 'phone', connectionId: 'c1', atMs: 999_000 });
    registry.recordHello({ username: 'u', deviceId: 'gametab', connectionId: 'c2', atMs: 999_000 });
    const sent = [];
    const handlers = [];
    const eventBus = {
      onClientMessage: (h) => handlers.push(h),
      sendToClient: (connectionId, message) => {
        sent.push(connectionId);
        setTimeout(() => handlers.forEach(h => h(connectionId, { type: 'push.ack', id: message.notification?.id })), 0);
        return true;
      },
    };
    const adapter = new AndroidAppPushAdapter({ eventBus, registry, clock: { now: () => new Date(1_000_000) }, ackTimeoutMs: 50 });
    expect((await adapter.send(card())).delivered).toBe(true);
    expect(sent).toEqual(['c1']);
  });
});

describe('deliveryRequired push-android', () => {
  it('never falls back to Home Assistant or the app channel', async () => {
    const ha = { channel: 'push', send: vi.fn(async () => ({ delivered: true })) };
    const app = { channel: 'app', send: vi.fn(async () => ({ delivered: true })) };
    const android = { channel: 'push-android', send: vi.fn(async () => ({ delivered: false, error: 'phone not connected' })) };
    const service = new NotificationService({
      adapters: [app, ha, android], preferenceLoader: () => new NotificationPreference({ approval: { critical: ['push', 'app'] } }),
    });
    const results = await service.send({
      title: 'Approval request', body: 'B', category: 'approval', urgency: 'critical',
      recipient: { username: 'u', deviceId: 'phone' }, actions, approval: prompt(),
      metadata: { username: 'u', deliveryRequired: 'push-android' },
    });
    expect(results).toEqual([expect.objectContaining({ channel: 'push-android', delivered: false })]);
    expect(ha.send).not.toHaveBeenCalled();
    expect(app.send).not.toHaveBeenCalled();
  });
});
