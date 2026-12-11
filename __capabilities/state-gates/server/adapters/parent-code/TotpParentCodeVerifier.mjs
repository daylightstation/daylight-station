import { createHmac, timingSafeEqual } from 'node:crypto';
import { IParentCodeVerifier } from '../../application/ports/IParentCodeVerifier.mjs';

const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

/** RFC 4648 base32 (spaces, '=' and case ignored) to bytes; null for anything else. Never echoes it. */
export function base32Bytes(secret) {
  if (typeof secret !== 'string') return null;
  const text = secret.replace(/[\s=]/g, '').toUpperCase();
  if (!text) return null;
  const out = [];
  let buffer = 0;
  let bits = 0;
  for (const char of text) {
    const value = BASE32.indexOf(char);
    if (value < 0) return null;
    buffer = ((buffer << 5) | value) & 0xffff;
    bits += 5;
    if (bits >= 8) {
      out.push((buffer >> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return out.length >= 10 ? Buffer.from(out) : null;
}

/** The six-digit code for one step (RFC 4226 HOTP over HMAC-SHA1). */
export function totpCode(key, step) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const hash = createHmac('sha1', key).update(counter).digest();
  const offset = hash[hash.length - 1] & 0x0f;
  const binary = ((hash[offset] & 0x7f) << 24) | (hash[offset + 1] << 16) | (hash[offset + 2] << 8) | hash[offset + 3];
  return String(binary % 1_000_000).padStart(6, '0');
}

/**
 * The parent code checked against the household's TOTP secret, the one the
 * tablet's padlock is built with. `loadSecret(householdId)` is supplied by
 * composition and read on every check (a rotated secret applies at once); the
 * secret is never returned, logged or cached here.
 */
export class TotpParentCodeVerifier extends IParentCodeVerifier {
  #loadSecret;
  constructor({ loadSecret }) {
    super();
    if (typeof loadSecret !== 'function') throw new TypeError('TotpParentCodeVerifier requires loadSecret');
    this.#loadSecret = loadSecret;
  }

  async #key(householdId) {
    return base32Bytes(await this.#loadSecret(householdId));
  }

  async isConfigured(householdId) {
    return (await this.#key(householdId)) !== null;
  }

  async matchStep(householdId, code, steps) {
    const key = await this.#key(householdId);
    if (!key || typeof code !== 'string' || !/^\d{6}$/.test(code)) return null;
    const given = Buffer.from(code);
    for (const step of steps) {
      if (timingSafeEqual(Buffer.from(totpCode(key, step)), given)) return step;
    }
    return null;
  }
}

export default TotpParentCodeVerifier;
