import { describe, it, expect, vi } from 'vitest';
import { bootstrapNotifications } from '#composition/modules/notifications.mjs';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { generateKeyPairSync, sign } from 'node:crypto';
import { createDeviceTrustModule } from '../../../__capabilities/device-trust/server/public.mjs';
import { DeviceKey } from '../../../__capabilities/device-trust/server/domain/DeviceKey.mjs';
import { buildProofStatement, decisionDigest } from '../../../__capabilities/device-trust/server/domain/ProofStatement.mjs';
import { MemoryKeyStore } from '../../../__capabilities/device-trust/server/application/usecases/fixtures/testPorts.mjs';

function fakeBus() {
  const msg = [], disc = [], sent = [];
  return {
    sent,
    publish() {}, broadcast() {},
    onClientMessage: cb => msg.push(cb),
    onClientDisconnection: cb => disc.push(cb),
    message: (id, m) => Promise.all(msg.map(cb => cb(id, m))),
    sendToClient(connectionId, m) {
      sent.push({ connectionId, m });
      if (m.type === 'push.notification') setTimeout(() => msg.forEach(cb => cb(connectionId, { type: 'push.ack', id: m.notification.id })), 5);
      return true;
    },
  };
}

const TOKEN = 'tok-wiring-0123456789';
const checkDeviceToken = (deviceId, token) => (deviceId === 'phone' && token === TOKEN ? true : 'wrong_token');
const deviceOwner = (deviceId) => (deviceId === 'phone' ? 'u' : null);

describe('bootstrapNotifications Android push wiring', () => {
  it('a hello with a wrong token or from another user is not used: the push goes to Home Assistant', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'notif-'));
    try {
      const eventBus = fakeBus();
      const callService = vi.fn().mockResolvedValue({});
      const cfg = { quiet_hours: { enabled: false }, cooldowns: {} };
      const { notificationService } = bootstrapNotifications({
        eventBus, haGateway: { callService }, resolveNotifyService: () => 'mobile_app_test',
        configService: { getHouseholdAppConfig: () => cfg, reloadHouseholdAppConfig: () => cfg },
        dataPath: dir, logger: { debug() {}, warn() {}, info() {}, child: () => ({ debug() {}, warn() {}, info() {} }) },
        checkDeviceToken, deviceOwner,
      });
      await eventBus.message('c1', { type: 'push.hello', username: 'u', deviceId: 'phone', token: 'nope' });
      await eventBus.message('c2', { type: 'push.hello', username: 'u', deviceId: 'phone' });
      await eventBus.message('c3', { type: 'push.hello', username: 'other', deviceId: 'phone', token: TOKEN });
      const results = await notificationService.send({ title: 'T', body: 'b', category: 'approval', urgency: 'high', metadata: { username: 'u', deliveryRequired: 'push' } });
      expect(results[0]).toMatchObject({ transport: 'ha' });
      expect(eventBus.sent).toEqual([]);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
  it('without a token check every hello is refused', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'notif-'));
    try {
      const eventBus = fakeBus();
      const cfg = { quiet_hours: { enabled: false }, cooldowns: {} };
      const { pushDevices } = bootstrapNotifications({
        eventBus, configService: { getHouseholdAppConfig: () => cfg, reloadHouseholdAppConfig: () => cfg },
        dataPath: dir, logger: { debug() {}, warn() {}, info() {}, child: () => ({ debug() {}, warn() {}, info() {} }) },
        deviceOwner,
      });
      await eventBus.message('c1', { type: 'push.hello', username: 'u', deviceId: 'phone', token: TOKEN });
      expect(pushDevices.devicesFor('u')).toEqual([]);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
  it('a phone that said hello gets the push, and Home Assistant is not called', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'notif-'));
    try {
      const eventBus = fakeBus();
      const callService = vi.fn().mockResolvedValue({});
      const cfg = { quiet_hours: { enabled: false }, cooldowns: {} };
      const { notificationService } = bootstrapNotifications({
        eventBus, haGateway: { callService }, resolveNotifyService: () => 'mobile_app_test',
        configService: { getHouseholdAppConfig: () => cfg, reloadHouseholdAppConfig: () => cfg },
        dataPath: dir, logger: { debug() {}, warn() {}, info() {}, child: () => ({ debug() {}, warn() {}, info() {} }) },
        checkDeviceToken, deviceOwner,
      });
      await eventBus.message('c1', { type: 'push.hello', username: 'u', deviceId: 'phone', token: TOKEN });
      const results = await notificationService.send({ title: 'Approval needed', body: 'b', category: 'approval', urgency: 'high', metadata: { username: 'u', deliveryRequired: 'push' } });
      expect(results[0]).toMatchObject({ delivered: true, channel: 'push', transport: 'android' });
      expect(callService).not.toHaveBeenCalled();
      expect(eventBus.sent[0]).toMatchObject({ connectionId: 'c1', m: { type: 'push.notification' } });
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
  it('without a phone the push goes to Home Assistant', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'notif-'));
    try {
      const callService = vi.fn().mockResolvedValue({});
      const cfg = { quiet_hours: { enabled: false }, cooldowns: {} };
      const { notificationService } = bootstrapNotifications({
        eventBus: fakeBus(), haGateway: { callService }, resolveNotifyService: () => 'mobile_app_test',
        configService: { getHouseholdAppConfig: () => cfg, reloadHouseholdAppConfig: () => cfg },
        dataPath: dir, logger: { debug() {}, warn() {}, info() {}, child: () => ({ debug() {}, warn() {}, info() {} }) },
      });
      const results = await notificationService.send({ title: 'T', body: 'b', category: 'approval', urgency: 'high', metadata: { username: 'u', deliveryRequired: 'push' } });
      expect(results[0]).toMatchObject({ channel: 'push', transport: 'ha' });
      expect(callService).toHaveBeenCalledWith('notify', 'mobile_app_test', { title: 'T', message: 'b' });
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
});

describe('bootstrapNotifications with device trust', () => {
  it('a phone with an active key gets push.challenge for an unsigned hello and is registered once it signs', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'notif-'));
    try {
      const pair = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
      const keys = new MemoryKeyStore([new DeviceKey({
        deviceId: 'phone', keyId: 'device-1', purpose: 'device', status: 'active',
        publicKeySpki: pair.publicKey.export({ type: 'spki', format: 'der' }).toString('base64url'),
        attestation: { securityLevel: 'StrongBox', verifiedBoot: 'Verified', packageName: 'p', signerDigest: 'd', userAuth: 'none' },
        enrolledAt: '2026-12-08T17:00:00.000Z', confirmedAt: '2026-12-08T17:01:00.000Z', confirmedBy: 'u',
      })]);
      const quiet = { debug() {}, warn() {}, info() {}, error() {} };
      const deviceProofs = createDeviceTrustModule({ ownerOf: deviceOwner, checkDeviceToken, adapters: { keys }, logger: quiet });
      const eventBus = fakeBus();
      const cfg = { quiet_hours: { enabled: false }, cooldowns: {} };
      const { pushDevices } = bootstrapNotifications({
        eventBus, configService: { getHouseholdAppConfig: () => cfg, reloadHouseholdAppConfig: () => cfg },
        dataPath: dir, logger: { ...quiet, child: () => quiet }, checkDeviceToken, deviceOwner, deviceProofs,
      });
      const base = { type: 'push.hello', username: 'u', deviceId: 'phone', token: TOKEN };
      await eventBus.message('c1', base);
      expect(pushDevices.devicesFor('u')).toEqual([]);
      const challenge = eventBus.sent.find((s) => s.m.type === 'push.challenge');
      expect(challenge).toMatchObject({ connectionId: 'c1', m: { id: expect.any(String), nonce: expect.any(String), expiresAt: expect.any(String) } });
      const signedAt = new Date().toISOString();
      const text = buildProofStatement({
        deviceId: 'phone', keyId: 'device-1', context: 'push:hello', subject: challenge.m.id,
        digest: decisionDigest(null), nonce: challenge.m.nonce, signedAt,
      });
      const signature = sign('sha256', Buffer.from(text, 'utf8'), { key: pair.privateKey, dsaEncoding: 'der' }).toString('base64url');
      await eventBus.message('c1', { ...base, proof: { keyId: 'device-1', nonceId: challenge.m.id, signedAt, signature } });
      expect(pushDevices.devicesFor('u')).toEqual([expect.objectContaining({ connectionId: 'c1' })]);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
});

describe('bootstrapNotifications action presses', () => {
  it('refuses a press without a device-key proof, even with a handler registered', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'notif-'));
    try {
      const cfg = { quiet_hours: { enabled: false }, cooldowns: {} };
      const { notificationActions } = bootstrapNotifications({
        eventBus: fakeBus(), configService: { getHouseholdAppConfig: () => cfg, reloadHouseholdAppConfig: () => cfg },
        dataPath: dir, logger: { debug() {}, warn() {}, info() {}, child: () => ({ debug() {}, warn() {}, info() {} }) },
      });
      const press = { notificationId: 'n1', actionId: 'DONOW_APPROVE_7', reply: null, username: 'u' };
      const handle = vi.fn(async () => ({ ok: true }));
      notificationActions.register({ matches: id => id.startsWith('DONOW_'), handle });
      expect(await notificationActions.execute(press)).toEqual({ ok: false, code: 'DEVICE_UNAUTHORIZED', reason: 'PROOF_REQUIRED' });
      expect(handle).not.toHaveBeenCalled();
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
});

import { createNotifyServiceRecipientResolver } from '#composition/modules/notifications.mjs';
describe('createNotifyServiceRecipientResolver', () => {
  const resolve = createNotifyServiceRecipientResolver({
    listUsernames: () => ['a', 'b'],
    profileNotifyService: u => (u === 'b' ? 'mobile_app_b_phone' : null),
    headOfHousehold: () => 'head',
  });
  it('finds the user whose profile names the target, with or without the notify. prefix', () => {
    expect(resolve('notify.mobile_app_b_phone')).toBe('b');
    expect(resolve('mobile_app_b_phone')).toBe('b');
  });
  it('falls back to the head of household', () => {
    expect(resolve('mobile_app_other')).toBe('head');
  });
  it('is null for no target', () => {
    expect(resolve(null)).toBeNull();
  });
});

import { createPushSender } from '#composition/modules/notifications.mjs';
describe('createPushSender', () => {
  it('turns a {title, message, data} push into one required push intent', async () => {
    const send = vi.fn().mockResolvedValue([{ delivered: true }]);
    const push = createPushSender({ notificationService: { send }, category: 'household_alert', urgency: 'high', source: 'harvester-health', recipient: () => 'head', haNotifyService: () => 'mobile_app_x' });
    await push({ title: 'T', message: 'M', data: { tag: 'h-1' } });
    const [intent] = send.mock.calls[0];
    expect(intent).toMatchObject({ title: 'T', body: 'M', category: 'household_alert', urgency: 'high', recipient: { username: 'head' },
      metadata: { username: 'head', deliveryRequired: 'push', pushData: { tag: 'h-1' }, haNotifyService: 'mobile_app_x', source: 'harvester-health' } });
    expect(intent.dedupeKey).toMatch(/^harvester-health:/);
  });
  it('omits the HA target when none is configured', async () => {
    const send = vi.fn().mockResolvedValue([]);
    await createPushSender({ notificationService: { send }, category: 'household_alert', source: 's', recipient: () => 'head' })({ title: 'T', message: 'M' });
    expect(send.mock.calls[0][0].metadata).not.toHaveProperty('haNotifyService');
  });
  it('is a no-op that says so when there is no notification service', async () => {
    expect(await createPushSender({ notificationService: null, category: 'household_alert', source: 's' })({ title: 'T', message: 'M' })).toEqual({ ok: false, results: [] });
  });
});

describe('createPushSender per-call target', () => {
  it('a per-call haNotifyService wins over the configured one', async () => {
    const send = vi.fn().mockResolvedValue([]);
    await createPushSender({ notificationService: { send }, category: 'household_alert', source: 's', recipient: () => 'head', haNotifyService: () => 'a' })({ title: 'T', message: 'M', haNotifyService: 'notify.mobile_app_tv_owner' });
    expect(send.mock.calls[0][0].metadata.haNotifyService).toBe('mobile_app_tv_owner');
  });
});

describe('review fixes: governed sends', () => {
  it('a createPushSender alert is delivered inside quiet hours and reports ok', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'notif-'));
    try {
      const callService = vi.fn().mockResolvedValue({});
      const cfg = { quiet_hours: { enabled: true, start: '00:00', end: '23:59' }, cooldowns: {} };
      const { notificationService } = bootstrapNotifications({
        eventBus: fakeBus(), haGateway: { callService }, resolveNotifyService: () => null,
        configService: { getHouseholdAppConfig: () => cfg, reloadHouseholdAppConfig: () => cfg, getHouseholdTimezone: () => 'UTC' },
        dataPath: dir, clock: { now: () => new Date('2026-11-21T12:00:00Z') },
        logger: { debug() {}, warn() {}, info() {}, child: () => ({ debug() {}, warn() {}, info() {} }) },
      });
      const push = createPushSender({ notificationService, category: 'household_alert', source: 'tv', recipient: () => 'head' });
      const res = await push({ title: "📺 TV didn't turn on", message: 'm', haNotifyService: 'mobile_app_x' });
      expect(res.ok).toBe(true);
      expect(callService).toHaveBeenCalledTimes(1);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
  it('reports ok:false when nothing delivered', async () => {
    const push = createPushSender({ notificationService: { send: async () => [{ delivered: false, channel: 'push' }] }, category: 'household_alert', source: 's', recipient: () => 'h' });
    expect(await push({ title: 'T', message: 'M' })).toMatchObject({ ok: false });
  });
});
