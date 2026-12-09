import { describe, it, expect } from 'vitest';
import {
  encodeName, decodeName, encodeValue, decodeValue, folderFor, parseFolder, SecretNameError,
} from './secretNames.mjs';

describe('secret names', () => {
  it.each([
    ['fullykiosk-piano', 'password'],
    ['donow', 'approvalsToken'],
    ['apk-tokens', 'portal-key'],
    ['plex', 'token'],
    ['google', 'GOOGLE_API_KEY'],
  ])('%s / %s round-trips', (service, field) => {
    const name = encodeName(service, field);
    expect(name).toBe(`${service}__${field}`);
    expect(decodeName(name)).toEqual({ service, field });
  });

  it('a field containing __ splits on the first separator only', () => {
    expect(decodeName('svc__a__b')).toEqual({ service: 'svc', field: 'a__b' });
  });

  it('a name with no separator is a flat secrets.yml key', () => {
    expect(decodeName('OPENAI_API_KEY')).toEqual({ flatKey: 'OPENAI_API_KEY' });
  });

  it('rejects a service containing __ and an empty field', () => {
    expect(() => encodeName('a__b', 'x')).toThrow(SecretNameError);
    expect(() => encodeName('plex', '')).toThrow(SecretNameError);
    expect(() => encodeName('', 'x')).toThrow(SecretNameError);
  });
});

describe('secret values', () => {
  it.each([
    ['plain', 'x'],
    ['empty string', ''],
    ['number', 42],
    ['float', 1.5],
    ['true', true],
    ['false', false],
    ['null', null],
    ['nested', { a: [1, { b: null }] }],
    ['list', ['x', 2]],
    ['json-looking string', '{"x":1}'],
    ['string with marker', 'json:abc'],
    ['yaml-looking string', 'key: value'],
  ])('%s round-trips with its exact type', (_label, value) => {
    expect(decodeValue(encodeValue(value))).toEqual(value);
  });

  it('a plain string is stored as itself', () => {
    expect(encodeValue('abc')).toBe('abc');
  });
});

describe('folders', () => {
  it('maps scopes to one-level folders', () => {
    expect(folderFor('system')).toBe('/system');
    expect(folderFor('secrets')).toBe('/system');
    expect(folderFor('household', { householdId: 'default' })).toBe('/household');
    expect(folderFor('household', { householdId: 'cabin' })).toBe('/household_cabin');
    expect(folderFor('user', { username: 'alice' })).toBe('/user_alice');
  });

  it('parses folder names back', () => {
    expect(parseFolder('system')).toEqual({ scope: 'system' });
    expect(parseFolder('household')).toEqual({ scope: 'household', householdId: 'default' });
    expect(parseFolder('household_cabin')).toEqual({ scope: 'household', householdId: 'cabin' });
    expect(parseFolder('user_alice')).toEqual({ scope: 'user', username: 'alice' });
    expect(parseFolder('random')).toBeNull();
  });

  it('rejects usernames that cannot be a folder name', () => {
    expect(() => folderFor('user', { username: 'web:alice' })).toThrow(SecretNameError);
    expect(() => folderFor('user', { username: '' })).toThrow(SecretNameError);
  });
});
