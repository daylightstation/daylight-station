import { afterEach, describe, expect, it } from 'vitest';
import { generateKeyPairSync, sign } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { InMemoryChallengeStore } from './InMemoryChallengeStore.mjs';
import { YamlDeviceKeyStore } from './YamlDeviceKeyStore.mjs';
import { NodeEcdsaSignatureVerifier } from './NodeEcdsaSignatureVerifier.mjs';
import { DeviceKey } from '../domain/DeviceKey.mjs';

describe('InMemoryChallengeStore', () => {
  it('a first consume is unused, every later one used', () => {
    const store = new InMemoryChallengeStore({ nowMs: () => 0 });
    const c = store.issue({ deviceId: 'phone', context: 'nfc:tap', subject: 'tap-1', expiresAtMs: 1000 });
    expect(c.nonce).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(store.consume(c.id)).toMatchObject({ used: false, challenge: { id: c.id, subject: 'tap-1' } });
    expect(store.consume(c.id)).toMatchObject({ used: true });
    expect(store.consume('c-unknown')).toBeNull();
  });

  it('drops expired challenges as it issues, and keeps at most perDevice live ones', () => {
    let now = 0;
    const store = new InMemoryChallengeStore({ nowMs: () => now, perDevice: 2 });
    const old = store.issue({ deviceId: 'phone', context: 'enroll', subject: null, expiresAtMs: 100 });
    now = 200;
    store.issue({ deviceId: 'phone', context: 'enroll', subject: null, expiresAtMs: 1000 });
    expect(store.consume(old.id)).toBeNull();
    const a = store.issue({ deviceId: 'phone', context: 'enroll', subject: null, expiresAtMs: 1000 });
    const b = store.issue({ deviceId: 'phone', context: 'enroll', subject: null, expiresAtMs: 1000 });
    const other = store.issue({ deviceId: 'gametab', context: 'enroll', subject: null, expiresAtMs: 1000 });
    expect(store.consume(a.id)).not.toBeNull();
    expect(store.consume(b.id)).not.toBeNull();
    expect(store.consume(other.id)).not.toBeNull();
  });
});

describe('YamlDeviceKeyStore', () => {
  let dir;
  afterEach(() => { if (dir) rmSync(dir, { recursive: true, force: true }); dir = null; });

  const key = (keyId, over = {}) => new DeviceKey({
    deviceId: 'phone', keyId, purpose: 'device', publicKeySpki: `PUB${keyId.replace(/[^A-Za-z0-9]/g, '')}`,
    attestation: { securityLevel: 'TrustedEnvironment', verifiedBoot: 'Verified', packageName: 'p', signerDigest: 'd', userAuth: 'none' },
    enrolledAt: '2026-12-08T10:00:00.000Z', ...over,
  });

  it('is empty without a file, and round-trips keys through one file', async () => {
    dir = mkdtempSync(path.join(tmpdir(), 'device-trust-'));
    const store = new YamlDeviceKeyStore({ basePath: () => path.join(dir, 'keys') });
    expect(await store.list(null)).toEqual([]);
    await store.saveAll([key('device-1'), key('device-2', { deviceId: 'gametab' })]);
    await store.saveAll([(await store.get('phone', 'device-1')).confirm({ by: 'owner', at: '2026-12-08T10:01:00.000Z' })]);
    expect((await store.list('phone')).map((k) => [k.keyId, k.status])).toEqual([['device-1', 'active']]);
    expect((await store.list(null))).toHaveLength(2);
    expect(await store.get('phone', 'device-2')).toBeNull();
    expect(readFileSync(path.join(dir, 'keys.yml'), 'utf8')).toContain('devices:');
  });

  it('throws on a corrupt file rather than reading it as empty', async () => {
    dir = mkdtempSync(path.join(tmpdir(), 'device-trust-'));
    writeFileSync(path.join(dir, 'keys.yml'), '- a\n- b\n');
    const store = new YamlDeviceKeyStore({ basePath: () => path.join(dir, 'keys') });
    await expect(store.list(null)).rejects.toThrow(/not a mapping/);
  });
});

describe('NodeEcdsaSignatureVerifier', () => {
  const pair = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const spki = pair.publicKey.export({ type: 'spki', format: 'der' }).toString('base64url');
  const signature = sign('sha256', Buffer.from('statement', 'utf8'), { key: pair.privateKey, dsaEncoding: 'der' }).toString('base64url');
  const verifier = new NodeEcdsaSignatureVerifier();

  it('verifies a P-256 DER signature and refuses other text, other keys and junk', () => {
    expect(verifier.verify({ publicKeySpki: spki, text: 'statement', signature })).toBe(true);
    expect(verifier.verify({ publicKeySpki: spki, text: 'statement!', signature })).toBe(false);
    const other = generateKeyPairSync('ec', { namedCurve: 'prime256v1' }).publicKey.export({ type: 'spki', format: 'der' }).toString('base64url');
    expect(verifier.verify({ publicKeySpki: other, text: 'statement', signature })).toBe(false);
    expect(verifier.verify({ publicKeySpki: 'junk', text: 'statement', signature: 'junk' })).toBe(false);
  });

  it('refuses a key on another curve', () => {
    const p384 = generateKeyPairSync('ec', { namedCurve: 'secp384r1' });
    const sig = sign('sha256', Buffer.from('s'), { key: p384.privateKey, dsaEncoding: 'der' }).toString('base64url');
    const spki384 = p384.publicKey.export({ type: 'spki', format: 'der' }).toString('base64url');
    expect(verifier.verify({ publicKeySpki: spki384, text: 's', signature: sig })).toBe(false);
  });
});
