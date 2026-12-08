/**
 * Stickers: NFC tags with a binding (home, when, variants, require, phone_response),
 * parsed by nfcTagsParser and resolved by NfcResolver against the tap's context.
 */
import { describe, it, expect } from 'vitest';
import { NfcResolver } from '../../../../../__capabilities/device-dispatch/server/domain/services/NfcResolver.mjs';
import { parseNfcTags } from '../../../../../__capabilities/device-dispatch/server/adapters/parsers/nfcTagsParser.mjs';
import { serializeNfcTags } from '../../../../../__capabilities/device-dispatch/server/adapters/parsers/nfcTagsSerializer.mjs';

const READERS = new Set(['phone', 'livingroom']);
const locations = {
  phone: { target: 'livingroom-tv', action: 'scene', auth_token: 'x', defaults: {} },
  livingroom: { target: 'livingroom-tv', action: 'play-next', auth_token: null, defaults: { volume: 15 } },
};
const contentIdResolver = { resolve: (c) => (c.startsWith('plex:') ? c : null) };

const STICKER = {
  note: 'Dining table, underside',
  home: 'dining-room',
  target: 'livingroom-tv',
  action: 'scene',
  scene: 'ambience',
  require: 'none',
  when: { time: '06:00-23:00' },
  phone_response: { attention: 'heads-up', title: 'TV: ambience', vibration: 'tick', timeoutSec: 4 },
  variants: [
    { when: { users: ['user_3'] }, scene: 'kids-ambience' },
    { when: { target_state: 'playing' }, action: 'clear', require: 'unlock', phone_response: { attention: 'passive', title: 'TV cleared' } },
  ],
};

const registryWith = (raw) => ({ locations, tags: parseNfcTags(raw, READERS) });
const noon = { userId: 'user_1', minuteOfDay: 12 * 60, weekday: 2, targetStateOf: () => 'idle' };
const resolve = (raw, ctx = noon, location = 'phone') => NfcResolver.resolve({
  location, value: '04a1b2c3d4e5f6', registry: registryWith(raw), contentIdResolver, ctx,
});

describe('nfcTagsParser: binding keys', () => {
  it('keeps the raw binding in global for round trips and the parsed form beside it', () => {
    const tags = parseNfcTags({ '04:A1:B2:C3:D4:E5:F6': STICKER }, READERS);
    const tag = tags['04a1b2c3d4e5f6'];
    expect(tag.overrides).toEqual({});
    expect(tag.global.when).toEqual({ time: '06:00-23:00' });
    expect(tag.global.phone_response.title).toBe('TV: ambience');
    expect(tag.binding.home).toBe('dining-room');
    expect(tag.binding.when.time).toEqual({ from: 360, to: 1380 });
    expect(tag.binding.variants).toHaveLength(2);
    expect(tag.binding.variants[1]).toMatchObject({ require: 'unlock', fields: { action: 'clear' } });
    expect(serializeNfcTags(tags)['04a1b2c3d4e5f6']).toEqual(STICKER);
  });

  it('a binding map is never taken for a reader override (no UNKNOWN_READER_OVERRIDE)', () => {
    expect(() => parseNfcTags({ aa: { scene: 'x', when: { days: ['sat'] }, phone_response: { title: 'Hi' } } }, READERS)).not.toThrow();
  });

  it('a tag without binding keys has no binding', () => {
    expect(parseNfcTags({ aa: { plex: 1 } }, READERS).aa).toEqual({ global: { plex: 1 }, overrides: {} });
  });

  it.each([
    ['an unknown condition', { scene: 'x', when: { hour: 6 } }, 'INVALID_WHEN'],
    ['a bad require', { scene: 'x', require: 'pin' }, 'INVALID_BINDING'],
    ['a response with no title', { scene: 'x', phone_response: { attention: 'heads-up' } }, 'INVALID_PHONE_RESPONSE'],
    ['a response with a bad level', { scene: 'x', phone_response: { title: 'a', attention: 'loud' } }, 'INVALID_PHONE_RESPONSE'],
    ['variants that are not a list', { scene: 'x', variants: { when: { users: ['a'] } } }, 'INVALID_BINDING'],
    ['a variant without when', { scene: 'x', variants: [{ scene: 'y' }] }, 'INVALID_BINDING'],
    ['a variant setting home', { scene: 'x', variants: [{ when: { users: ['a'] }, home: 'den' }] }, 'INVALID_BINDING'],
    ['a variant with a nested map', { scene: 'x', variants: [{ when: { users: ['a'] }, data: { a: 1 } }] }, 'INVALID_BINDING'],
  ])('refuses %s', (_name, entry, code) => {
    expect(() => parseNfcTags({ aa: entry }, READERS)).toThrow(expect.objectContaining({ code }));
  });

  it('with onSkip a bad sticker drops alone', () => {
    const skipped = [];
    const tags = parseNfcTags({ aa: { scene: 'x', require: 'pin' }, bb: { scene: 'y' } }, READERS, { onSkip: (s) => skipped.push(s) });
    expect(Object.keys(tags)).toEqual(['bb']);
    expect(skipped).toEqual([expect.objectContaining({ kind: 'tag', id: 'aa', code: 'INVALID_BINDING' })]);
  });
});

describe('NfcResolver: stickers', () => {
  it('fires inside its window and carries the binding summary, never as params', () => {
    const intent = resolve({ '04a1b2c3d4e5f6': STICKER });
    expect(intent).toMatchObject({ action: 'scene', scene: 'ambience', target: 'livingroom-tv', location: 'phone' });
    expect(intent.binding).toEqual({
      require: 'none', home: 'dining-room', label: 'TV: ambience',
      phoneResponse: { attention: 'heads-up', title: 'TV: ambience', vibration: 'tick', timeoutSec: 4 },
    });
    for (const key of ['home', 'when', 'variants', 'require', 'phone_response', 'note']) expect(intent.params).not.toHaveProperty(key);
  });

  it('outside its window it is refused with the binding, and nothing resolves', () => {
    const out = resolve({ '04a1b2c3d4e5f6': STICKER }, { ...noon, minuteOfDay: 23 * 60 + 30 });
    expect(out).toEqual({ refused: 'CONDITION_NOT_MET', location: 'phone', binding: expect.objectContaining({ label: 'TV: ambience' }) });
  });

  it('a variant chosen by the user overrides the tag fields', () => {
    const intent = resolve({ '04a1b2c3d4e5f6': STICKER }, { ...noon, userId: 'user_3' });
    expect(intent.scene).toBe('kids-ambience');
    expect(intent.binding.phoneResponse.title).toBe('TV: ambience');
  });

  it('a variant chosen by the target state reads the tag target and brings its own require and response', () => {
    const seen = [];
    const intent = resolve({ '04a1b2c3d4e5f6': STICKER }, { ...noon, targetStateOf: (id) => { seen.push(id); return 'playing'; } });
    expect(seen).toEqual(['livingroom-tv']);
    expect(intent.action).toBe('clear');
    expect(intent.binding).toMatchObject({ require: 'unlock', label: 'TV cleared', phoneResponse: { attention: 'passive', title: 'TV cleared' } });
  });

  it('the first matching variant wins', () => {
    const intent = resolve({ '04a1b2c3d4e5f6': STICKER }, { ...noon, userId: 'user_3', targetStateOf: () => 'playing' });
    expect(intent.scene).toBe('kids-ambience');
    expect(intent.action).toBe('scene');
  });

  it('a sticker resolves at any reader, and the reader override still wins over a variant', () => {
    const raw = { '04a1b2c3d4e5f6': { ...STICKER, livingroom: { scene: 'reader-scene' } } };
    expect(resolve(raw, { ...noon, userId: 'user_3' }, 'livingroom').scene).toBe('reader-scene');
  });

  it('with no response, the label is the note', () => {
    const { phone_response: _drop, ...raw } = STICKER;
    expect(resolve({ '04a1b2c3d4e5f6': raw }).binding.label).toBe('Dining table, underside');
  });

  it('a tap with no context fails a users condition rather than passing it', () => {
    const raw = { '04a1b2c3d4e5f6': { scene: 'x', action: 'scene', when: { users: ['user_1'] } } };
    expect(NfcResolver.resolve({ location: 'phone', value: '04a1b2c3d4e5f6', registry: registryWith(raw), contentIdResolver }))
      .toMatchObject({ refused: 'CONDITION_NOT_MET' });
  });

  it('a plain tag carries no binding', () => {
    const intent = resolve({ '04a1b2c3d4e5f6': { plex: 5 } }, noon, 'livingroom');
    expect(intent.binding).toBeUndefined();
    expect(intent.content).toBe('plex:5');
  });

  it('contentTags ignores the binding keys when expanding shorthand', () => {
    const tags = parseNfcTags({ aa: { plex: 7, home: 'den', require: 'unlock' } }, READERS);
    expect(NfcResolver.contentTags({ registry: { tags }, contentIdResolver })).toEqual([{ uid: 'aa', contentId: 'plex:7', note: null }]);
  });
});
