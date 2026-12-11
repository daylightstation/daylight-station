import { describe, it, expect, afterEach } from 'vitest';
import { ValidationError } from '#domains/core/errors/index.mjs';
import { isSafeKey, ownGet, ownSet, withoutUnsafeKeys } from './safeKeys.mjs';

describe('safeKeys', () => {
  afterEach(() => { delete Object.prototype.polluted; });

  it('knows the keys that reach a prototype', () => {
    for (const k of ['__proto__', 'constructor', 'prototype']) expect(isSafeKey(k)).toBe(false);
    expect(isSafeKey('plex:643800')).toBe(true);
    expect(isSafeKey('')).toBe(false);
    expect(isSafeKey(42)).toBe(false);
  });

  it('ownGet answers own properties only', () => {
    expect(ownGet({ a: 1 }, 'a')).toBe(1);
    expect(ownGet({}, 'toString')).toBeUndefined();
    expect(ownGet({}, '__proto__')).toBeUndefined();
    expect(ownGet(null, 'a')).toBeUndefined();
    expect(ownGet('str', 'length')).toBeUndefined();
  });

  it('ownSet refuses a prototype key and writes nothing', () => {
    const o = {};
    expect(() => ownSet(o, '__proto__', { polluted: true })).toThrow(ValidationError);
    expect(({}).polluted).toBeUndefined();
    ownSet(o, 'k', 1);
    expect(Object.hasOwn(o, 'k')).toBe(true);
  });

  it('withoutUnsafeKeys drops prototype keys at every depth', () => {
    const doc = JSON.parse('{"collections":{"__proto__":{"polluted":true},"plex:1":{"constructor":{"x":1},"default":{"playbackRate":2}}}}');
    const clean = withoutUnsafeKeys(doc);
    expect(clean).toEqual({ collections: { 'plex:1': { default: { playbackRate: 2 } } } });
    expect(Object.hasOwn(clean.collections, '__proto__')).toBe(false);
    expect(({}).polluted).toBeUndefined();
  });
});
