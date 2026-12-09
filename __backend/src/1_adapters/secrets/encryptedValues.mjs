// __backend/src/1_adapters/secrets/encryptedValues.mjs

import crypto from 'crypto';

/**
 * One encrypted value, SOPS-style but not SOPS-compatible:
 *
 *   ENC[AES256_GCM,data:<b64>,iv:<b64 12 bytes>,tag:<b64>,type:str|json]
 *
 * AES-256-GCM with a fresh IV per value. The additional authenticated data
 * is `${relativePath}#${field}`, so a value copied to another field or file
 * fails to decrypt instead of silently becoming that field's value.
 * Errors carry a code, never the value or the ciphertext.
 */

export class EncryptedValueError extends Error {
  constructor(message, code) {
    super(message);
    this.name = 'EncryptedValueError';
    this.code = code;
  }
}

const PATTERN = /^ENC\[AES256_GCM,data:([A-Za-z0-9+/=]*),iv:([A-Za-z0-9+/=]+),tag:([A-Za-z0-9+/=]+),type:(str|json)\]$/;

export function isEncrypted(value) {
  return typeof value === 'string' && value.startsWith('ENC[');
}

export function keyId(key) {
  return crypto.createHash('sha256').update(key).digest('hex').slice(0, 8);
}

/**
 * @param {any} value - strings stay strings; anything else round-trips through JSON
 * @param {Buffer} key - 32 bytes
 * @param {string} aad
 */
export function encryptValue(value, key, aad) {
  const type = typeof value === 'string' ? 'str' : 'json';
  const plain = Buffer.from(type === 'str' ? value : JSON.stringify(value), 'utf8');
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(aad, 'utf8'));
  const data = Buffer.concat([cipher.update(plain), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `ENC[AES256_GCM,data:${data.toString('base64')},iv:${iv.toString('base64')},tag:${tag.toString('base64')},type:${type}]`;
}

export function decryptValue(str, key, aad) {
  const m = typeof str === 'string' ? str.match(PATTERN) : null;
  if (!m) throw new EncryptedValueError('encrypted value is malformed', 'malformed');
  const [, data, iv, tag, type] = m;
  let plain;
  try {
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64'));
    decipher.setAAD(Buffer.from(aad, 'utf8'));
    decipher.setAuthTag(Buffer.from(tag, 'base64'));
    plain = Buffer.concat([decipher.update(Buffer.from(data, 'base64')), decipher.final()]).toString('utf8');
  } catch {
    throw new EncryptedValueError('encrypted value failed authentication (wrong key, moved, or altered)', 'auth_failed');
  }
  if (type === 'str') return plain;
  try {
    return JSON.parse(plain);
  } catch {
    throw new EncryptedValueError('encrypted value is malformed', 'malformed');
  }
}

export const ENCRYPTION_META = '_encryption';

/**
 * A whole auth file, encrypted: `_encryption: {version, key_id}` + one
 * ENC[...] per top-level field, each bound to `${relativePath}#${field}`.
 */
export function encryptDocument(relativePath, fields, key) {
  const doc = { [ENCRYPTION_META]: { version: 1, key_id: keyId(key) } };
  for (const [field, value] of Object.entries(fields ?? {})) {
    if (field === ENCRYPTION_META) continue;
    doc[field] = encryptValue(value, key, `${relativePath}#${field}`);
  }
  return doc;
}
