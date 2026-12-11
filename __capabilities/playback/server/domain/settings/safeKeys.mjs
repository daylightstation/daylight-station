/**
 * Map keys that come from outside (content ids, collection keys, intents, YAML) index the
 * remembered-settings document. A key that names a prototype would read or write
 * Object.prototype, so every read is own-property only and every write refuses those keys.
 */
import { ValidationError } from '#domains/core/errors/index.mjs';

export const UNSAFE_KEYS = Object.freeze(['__proto__', 'constructor', 'prototype']);
const UNSAFE = new Set(UNSAFE_KEYS);

const isObject = (v) => v != null && typeof v === 'object';

export function isSafeKey(key) {
  return typeof key === 'string' && key !== '' && !UNSAFE.has(key);
}

/** obj[key] when it is obj's own property, else undefined. */
export function ownGet(obj, key) {
  return isObject(obj) && typeof key === 'string' && Object.hasOwn(obj, key) ? obj[key] : undefined;
}

/** obj[key] = value as an own property; refuses a prototype key. */
export function ownSet(obj, key, value) {
  if (!isSafeKey(key)) throw new ValidationError('key is not allowed', { field: 'key', value: key });
  Object.defineProperty(obj, key, { value, writable: true, enumerable: true, configurable: true });
  return value;
}

/** A plain copy of a loaded document with every prototype key dropped, at every depth. */
export function withoutUnsafeKeys(value) {
  if (Array.isArray(value)) return value.map(withoutUnsafeKeys);
  if (!isObject(value)) return value;
  const out = {};
  for (const key of Object.keys(value)) {
    if (isSafeKey(key)) ownSet(out, key, withoutUnsafeKeys(value[key]));
  }
  return out;
}
