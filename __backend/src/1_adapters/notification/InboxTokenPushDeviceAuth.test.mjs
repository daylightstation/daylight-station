import { describe, it, expect, vi, beforeEach } from 'vitest';
import { generateKeyPairSync, sign } from 'node:crypto';
import { InboxTokenPushDeviceAuth } from './InboxTokenPushDeviceAuth.mjs';
import { createDeviceTrustModule } from '../../../../__capabilities/device-trust/server/public.mjs';
import { DeviceKey } from '../../../../__capabilities/device-trust/server/domain/DeviceKey.mjs';
import { buildProofStatement, decisionDigest } from '../../../../__capabilities/device-trust/server/domain/ProofStatement.mjs';
import { MemoryKeyStore } from '../../../../__capabilities/device-trust/server/application/usecases/fixtures/testPorts.mjs';

const TOKEN = 'tok-0123456789abcdef-secret';
const checkToken = (deviceId, presented) => (deviceId === 'phone' && presented === TOKEN ? true : 'wrong_token');
const ownerOf = (deviceId) => ({ phone: 'kc' }[deviceId] ?? null);
const spyLogger = () => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() });
const hello = (over = {}) => ({ type: 'push.hello', username: 'kc', deviceId: 'phone', token: TOKEN, ...over });
const quiet = { info() {}, warn() {}, error() {}, debug() {} };

function logged(logger) {
  return JSON.stringify(Object.values(logger).flatMap(fn => fn.mock.calls));
}

describe('InboxTokenPushDeviceAuth.allowHello on the token', () => {
  it('allows the device\'s own token from its owner', async () => {
    expect(await new InboxTokenPushDeviceAuth({ checkToken, ownerOf }).allowHello('c1', hello())).toEqual({ ok: true });
  });
  it.each([
    ['a wrong token', hello({ token: 'nope' }), 'wrong_token'],
    ['no token', hello({ token: undefined }), 'no_token'],
    ['an empty token', hello({ token: '' }), 'no_token'],
    ['another user than the owner', hello({ username: 'someone' }), 'owner_mismatch'],
    ['no device id', hello({ deviceId: undefined }), 'no_device'],
  ])('refuses %s, logging the reason and never the token', async (_name, message, reason) => {
    const logger = spyLogger();
    expect(await new InboxTokenPushDeviceAuth({ checkToken, ownerOf, logger }).allowHello('c1', message)).toEqual({ ok: false, reason });
    expect(logger.warn).toHaveBeenCalledWith('notification.android.hello-unauthorized', expect.objectContaining({ reason }));
    expect(logged(logger)).not.toContain(TOKEN);
  });
  it('refuses a device with no owner in its config', async () => {
    const auth = new InboxTokenPushDeviceAuth({ checkToken: () => true, ownerOf: () => null });
    expect(await auth.allowHello('c1', hello())).toEqual({ ok: false, reason: 'no_owner' });
  });
  it('passes the token check\'s own reason through', async () => {
    const auth = new InboxTokenPushDeviceAuth({ checkToken: () => 'no_token_configured', ownerOf });
    expect(await auth.allowHello('c1', hello())).toEqual({ ok: false, reason: 'no_token_configured' });
  });
  it('fails closed without a token check, or when it throws', async () => {
    expect((await new InboxTokenPushDeviceAuth({ ownerOf }).allowHello('c1', hello())).ok).toBe(false);
    const logger = spyLogger();
    const auth = new InboxTokenPushDeviceAuth({ checkToken: () => { throw new Error(TOKEN); }, ownerOf, logger });
    expect((await auth.allowHello('c1', hello())).ok).toBe(false);
    expect(logged(logger)).not.toContain(TOKEN);
  });
});

describe('InboxTokenPushDeviceAuth with device trust', () => {
  const pair = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const rogue = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const NOW = Date.parse('2026-12-08T18:00:00.000Z');
  let keys; let trust; let auth; let logger;

  const deviceKey = (status) => new DeviceKey({
    deviceId: 'phone', keyId: 'device-1', purpose: 'device', status,
    publicKeySpki: pair.publicKey.export({ type: 'spki', format: 'der' }).toString('base64url'),
    attestation: { securityLevel: 'StrongBox', verifiedBoot: 'Verified', packageName: 'p', signerDigest: 'd', userAuth: 'none' },
    enrolledAt: '2026-12-08T17:00:00.000Z', confirmedAt: status === 'active' ? '2026-12-08T17:01:00.000Z' : null,
    confirmedBy: status === 'active' ? 'kc' : null,
  });

  beforeEach(() => {
    keys = new MemoryKeyStore([deviceKey('active')]);
    trust = createDeviceTrustModule({ ownerOf, checkDeviceToken: checkToken, now: () => NOW, adapters: { keys }, logger: quiet });
    logger = spyLogger();
    auth = new InboxTokenPushDeviceAuth({ checkToken, ownerOf, deviceProofs: trust, logger });
  });

  /** What the phone does with a push.challenge: sign the hello statement with its device key. */
  const signedHello = (challenge, { key = pair, keyId = 'device-1' } = {}) => {
    const signedAt = new Date(NOW).toISOString();
    const text = buildProofStatement({
      deviceId: 'phone', keyId, context: 'push:hello', subject: challenge.id, digest: decisionDigest(null), nonce: challenge.nonce, signedAt,
    });
    const signature = sign('sha256', Buffer.from(text, 'utf8'), { key: key.privateKey, dsaEncoding: 'der' }).toString('base64url');
    return hello({ proof: { keyId, nonceId: challenge.id, signedAt, signature } });
  };

  it('with an active key, an unsigned hello is refused with a challenge; a signed one proves the connection', async () => {
    const first = await auth.allowHello('c1', hello());
    expect(first).toMatchObject({ ok: false, reason: 'proof_required', challenge: { id: expect.any(String), nonce: expect.any(String) } });
    expect(await auth.allowHello('c1', signedHello(first.challenge))).toEqual({ ok: true });
    expect(await auth.allowHello('c1', hello())).toEqual({ ok: true });
    expect(logger.info).toHaveBeenCalledWith('notification.android.hello-proven', expect.objectContaining({ deviceId: 'phone', keyId: 'device-1' }));
  });

  it('a proven connection is forgotten when it closes; another connection must prove itself', async () => {
    const first = await auth.allowHello('c1', hello());
    await auth.allowHello('c1', signedHello(first.challenge));
    expect((await auth.allowHello('c2', hello())).ok).toBe(false);
    auth.forgetConnection('c1');
    expect((await auth.allowHello('c1', hello())).reason).toBe('proof_required');
  });

  it('a replayed signed hello is refused NONCE_USED, with a new challenge', async () => {
    const first = await auth.allowHello('c1', hello());
    const signed = signedHello(first.challenge);
    await auth.allowHello('c1', signed);
    const replay = await auth.allowHello('c9', signed);
    expect(replay).toMatchObject({ ok: false, reason: 'proof_nonce_used', challenge: expect.any(Object) });
  });

  it('a hello signed by another key is refused', async () => {
    const first = await auth.allowHello('c1', hello());
    expect(await auth.allowHello('c1', signedHello(first.challenge, { key: rogue }))).toMatchObject({ ok: false, reason: 'proof_signature_invalid' });
  });

  it('a device whose key is still pending is accepted on its token, signed or not', async () => {
    keys.keys.clear();
    await keys.saveAll([deviceKey('pending')]);
    expect(await auth.allowHello('c1', hello())).toEqual({ ok: true });
    const challenge = trust.issueChallenge({ deviceId: 'phone', context: 'push:hello' }).challenge;
    expect(await auth.allowHello('c2', signedHello(challenge))).toEqual({ ok: true });
  });

  it('the token is checked before any proof', async () => {
    expect(await auth.allowHello('c1', hello({ token: 'nope' }))).toEqual({ ok: false, reason: 'wrong_token' });
  });

  it('never logs the token, the nonce or the signature', async () => {
    const first = await auth.allowHello('c1', hello());
    const signed = signedHello(first.challenge);
    await auth.allowHello('c1', signed);
    const all = logged(logger);
    expect(all).not.toContain(TOKEN);
    expect(all).not.toContain(first.challenge.nonce);
    expect(all).not.toContain(signed.proof.signature);
  });

  describe('allowPress', () => {
    const signedPress = ({ notificationId = 'n-1', actionId = 'SNOOZE', reply = null, key = pair } = {}) => {
      const { challenge } = trust.issueChallenge({ deviceId: 'phone', context: 'notification:press', subject: notificationId });
      const signedAt = new Date(NOW).toISOString();
      const text = buildProofStatement({
        deviceId: 'phone', keyId: 'device-1', context: 'notification:press', subject: notificationId,
        digest: decisionDigest({ decision: actionId, message: reply }), nonce: challenge.nonce, signedAt,
      });
      const signature = sign('sha256', Buffer.from(text, 'utf8'), { key: key.privateKey, dsaEncoding: 'der' }).toString('base64url');
      return { notificationId, actionId, reply, username: 'kc', deviceId: 'phone', proof: { keyId: 'device-1', nonceId: challenge.id, signedAt, signature } };
    };

    it('allows a press signed by the device key once, naming the actor', async () => {
      const press = signedPress();
      expect(await auth.allowPress(press)).toEqual({ ok: true, actor: { deviceId: 'phone', userId: 'kc', keyId: 'device-1', biometric: false } });
      expect(await auth.allowPress(press)).toEqual({ ok: false, code: 'NONCE_USED' });
    });

    it('refuses a press with no proof, another action than signed, or another user', async () => {
      expect(await auth.allowPress({ notificationId: 'n', actionId: 'A', username: 'kc' })).toEqual({ ok: false, code: 'PROOF_REQUIRED' });
      expect(await auth.allowPress({ ...signedPress(), actionId: 'DELETE' })).toEqual({ ok: false, code: 'SIGNATURE_INVALID' });
      expect(await auth.allowPress({ ...signedPress(), username: 'someone' })).toEqual({ ok: false, code: 'OWNER_MISMATCH' });
    });

    it('without device trust every press is refused', async () => {
      expect(await new InboxTokenPushDeviceAuth({ checkToken, ownerOf }).allowPress(signedPress())).toEqual({ ok: false, code: 'PROOF_REQUIRED' });
    });

    describe('with a handler requirement (an approval)', () => {
      const REQUEST = 'apr-0123456789abcdef';
      const decision = { decision: 'approve', terms: { minutes: 15 }, message: null };
      const requirement = (needs = 'device', signed = decision) => ({ context: 'approval:decide', subject: REQUEST, needs, decision: signed });
      const approvalPress = ({ signed = decision, deviceId = 'phone' } = {}) => {
        const { challenge } = trust.issueChallenge({ deviceId, context: 'approval:decide', subject: REQUEST, ttlMs: 20 * 60_000 });
        const signedAt = new Date(NOW).toISOString();
        const text = buildProofStatement({
          deviceId: 'phone', keyId: 'device-1', context: 'approval:decide', subject: REQUEST,
          digest: decisionDigest(signed), nonce: challenge.nonce, signedAt,
        });
        const signature = sign('sha256', Buffer.from(text, 'utf8'), { key: pair.privateKey, dsaEncoding: 'der' }).toString('base64url');
        return { notificationId: 'n-9', actionId: `APPROVAL_${REQUEST}_APPROVE`, reply: null, username: null, deviceId: 'phone',
          proof: { keyId: 'device-1', nonceId: challenge.id, signedAt, signature } };
      };

      it('verifies the approval statement over the decision, once', async () => {
        const press = approvalPress();
        expect(await auth.allowPress(press, requirement())).toMatchObject({ ok: true, actor: { deviceId: 'phone', userId: 'kc' } });
        expect(await auth.allowPress(press, requirement())).toEqual({ ok: false, code: 'NONCE_USED' });
      });
      it('refuses terms other than the ones signed', async () => {
        const press = approvalPress();
        expect(await auth.allowPress(press, requirement('device', { ...decision, terms: { minutes: 60 } }))).toEqual({ ok: false, code: 'SIGNATURE_INVALID' });
      });
      it('refuses the device key where the biometric key is needed, keeping the nonce', async () => {
        const press = approvalPress();
        expect(await auth.allowPress(press, requirement('biometric'))).toEqual({ ok: false, code: 'KEY_PURPOSE' });
        expect((await auth.allowPress(press, requirement('device'))).ok).toBe(true);
      });
      it('refuses a proof presented as another device', async () => {
        const press = approvalPress();
        expect(await auth.allowPress({ ...press, deviceId: 'gametab' }, requirement())).toEqual({ ok: false, code: 'KEY_WRONG_DEVICE' });
      });
      it('refuses a nonce issued for another request', async () => {
        const press = approvalPress();
        expect(await auth.allowPress(press, { ...requirement(), subject: 'apr-ffffffffffffffff' })).toEqual({ ok: false, code: 'NONCE_MISMATCH' });
      });
    });
  });
});
