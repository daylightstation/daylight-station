import { describe, it, expect } from 'vitest';
import crypto from 'crypto';
import { encryptValue, decryptValue, isEncrypted, keyId, EncryptedValueError } from './encryptedValues.mjs';

const KEY = crypto.randomBytes(32);
const AAD = 'household/auth/plex.yml#token';

describe('value cipher', () => {
  it.each([['x'], [''], [42], [false], [{ a: [1, { b: null }] }], ['json:looking'], ['{"x":1}']])('round-trips %j', (value) => {
    const enc = encryptValue(value, KEY, AAD);
    expect(isEncrypted(enc)).toBe(true);
    expect(enc).toMatch(/^ENC\[AES256_GCM,data:[A-Za-z0-9+/=]*,iv:[A-Za-z0-9+/=]+,tag:[A-Za-z0-9+/=]+,type:(str|json)\]$/);
    expect(decryptValue(enc, KEY, AAD)).toEqual(value);
  });

  it('a wrong key fails with auth_failed', () => {
    const enc = encryptValue('x', KEY, AAD);
    expect(() => decryptValue(enc, crypto.randomBytes(32), AAD)).toThrow(expect.objectContaining({ code: 'auth_failed' }));
  });

  it('a value moved to another field or file fails with auth_failed', () => {
    const enc = encryptValue('x', KEY, AAD);
    expect(() => decryptValue(enc, KEY, 'household/auth/plex.yml#other')).toThrow(expect.objectContaining({ code: 'auth_failed' }));
  });

  it('a flipped byte fails with auth_failed', () => {
    const enc = encryptValue('some value', KEY, AAD);
    const data = enc.match(/data:([^,]+)/)[1];
    const bytes = Buffer.from(data, 'base64');
    bytes[0] ^= 1;
    const tampered = enc.replace(data, bytes.toString('base64'));
    expect(() => decryptValue(tampered, KEY, AAD)).toThrow(expect.objectContaining({ code: 'auth_failed' }));
  });

  it('a malformed value fails with malformed and never echoes it', () => {
    let err;
    try { decryptValue('ENC[AES256_GCM,garbage-secretish]', KEY, AAD); } catch (e) { err = e; }
    expect(err).toBeInstanceOf(EncryptedValueError);
    expect(err.code).toBe('malformed');
    expect(err.message).not.toContain('garbage-secretish');
  });

  it('two encryptions of one value differ (fresh IV)', () => {
    expect(encryptValue('x', KEY, AAD)).not.toBe(encryptValue('x', KEY, AAD));
  });

  it('isEncrypted is false for plain values', () => {
    expect(isEncrypted('plain')).toBe(false);
    expect(isEncrypted(5)).toBe(false);
  });

  it('keyId is 8 hex chars of sha256 and stable', () => {
    expect(keyId(KEY)).toMatch(/^[0-9a-f]{8}$/);
    expect(keyId(KEY)).toBe(crypto.createHash('sha256').update(KEY).digest('hex').slice(0, 8));
  });
});
