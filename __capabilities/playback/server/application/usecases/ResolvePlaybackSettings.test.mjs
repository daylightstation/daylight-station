import { describe, it, expect, vi } from 'vitest';
import { ResolvePlaybackSettings } from './ResolvePlaybackSettings.mjs';
import { ValidationError } from '#domains/core/errors/index.mjs';
import { InfrastructureError } from '#system/utils/errors/index.mjs';

const item = { id: 'plex:643861', source: 'plex', metadata: { type: 'episode', grandparentId: '643800' } };
// Same shape as RegistryContentCatalogGateway: resolveSource(source, compoundId) -> { source, localId } | null.
const catalog = (overrides = {}) => ({
  resolveSource: vi.fn((source, localId) => (source === 'plex' ? { source, localId } : null)),
  resolve: vi.fn(() => null),
  getItem: vi.fn(async () => item),
  progressNamespace: vi.fn(async () => 'plex/17_lectures'),
  ...overrides,
});
const policy = {
  intentDefaults: (id) => (id === 'drive' ? { quality: 'audio' } : id === 'default' ? {} : null),
  contentClassFor: vi.fn(({ libraryId }) => (libraryId === 'plex/17_lectures' ? 'spoken' : 'screen')),
  collectionDefaults: () => ({}),
  libraryDefaults: () => ({}),
  ceilingFor: ({ network }) => (network === 'metered' ? '480' : null),
};
const prefs = (doc) => ({ findPreferences: async () => doc, savePreferences: async () => {} });
const viewers = { personFor: ({ deviceId }) => (deviceId === 'fleet:phone' ? 'kc' : null) };
const quiet = { debug: vi.fn(), info: vi.fn(), warn: vi.fn() };
const make = (doc = {}, contentCatalog = catalog(), extra = {}) => new ResolvePlaybackSettings({
  contentCatalog, preferenceRepository: prefs(doc), contextPolicy: policy, viewerDirectory: viewers, logger: quiet, ...extra,
});

describe('ResolvePlaybackSettings', () => {
  it('resolves a remembered course speed for the phone owner', async () => {
    const uc = make({ collections: { 'plex:643800': { default: { playbackRate: 2, quality: '480' } } } });
    const r = await uc.execute({ contentId: 'plex:643861', deviceId: 'fleet:phone' });
    expect(r.context).toEqual({
      personId: 'kc', collectionKey: 'plex:643800', contentClass: 'spoken', intent: 'default', libraryId: 'plex/17_lectures',
      resolved: true, intentKnown: true,
    });
    expect(r.settings.playbackRate).toEqual({ value: 2, source: 'remembered' });
  });

  it('looks the item up the way RecordPlaybackProgress does', async () => {
    const c = catalog();
    await make({}, c).execute({ contentId: 'plex:643861', deviceId: 'fleet:phone' });
    expect(c.resolveSource).toHaveBeenCalledWith('plex', 'plex:643861');
    expect(c.getItem).toHaveBeenCalledWith({ source: 'plex', localId: 'plex:643861' }, 'plex:643861');
    expect(c.progressNamespace).toHaveBeenCalledWith({ source: 'plex', localId: 'plex:643861' }, 'plex:643861');
  });

  it('driving keeps the course speed and takes audio', async () => {
    const uc = make({ collections: { 'plex:643800': { default: { playbackRate: 2 } } } });
    const r = await uc.execute({ contentId: 'plex:643861', deviceId: 'fleet:phone', intent: 'drive' });
    expect(r.settings.playbackRate.value).toBe(2);
    expect(r.settings.quality.value).toBe('audio');
  });

  it('a metered network caps quality', async () => {
    const r = await make().execute({ contentId: 'plex:643861', deviceId: 'fleet:phone', network: 'metered' });
    expect(r.settings.quality).toMatchObject({ value: '480', capped: true });
  });

  it('an unknown person still resolves, from config and class only', async () => {
    const r = await make({ collections: { 'plex:643800': { default: { playbackRate: 2 } } } })
      .execute({ contentId: 'plex:643861', deviceId: 'living-room' });
    expect(r.context.personId).toBeNull();
    expect(r.settings.playbackRate).toEqual({ value: 1, source: 'class' });
  });

  it('an unknown intent falls back to default', async () => {
    const r = await make().execute({ contentId: 'plex:643861', deviceId: 'fleet:phone', intent: 'nope' });
    expect(r.context).toMatchObject({ intent: 'default', intentKnown: false });
  });

  it('an item that cannot be resolved still answers, keyed by its content id', async () => {
    policy.contentClassFor.mockClear();
    const c = catalog({ resolveSource: vi.fn(() => null) });
    const r = await make({}, c).execute({ contentId: 'mystery:42', deviceId: 'fleet:phone' });
    expect(r.context).toMatchObject({ collectionKey: 'mystery:42', libraryId: null, contentClass: 'screen', resolved: false });
    expect(policy.contentClassFor).toHaveBeenCalledWith({ collectionKey: 'mystery:42', libraryId: null, mediaKind: null });
    expect(r.settings.playbackRate).toEqual({ value: 1, source: 'class' });
  });

  it('a source that has no such item still answers, keyed by its content id', async () => {
    const r = await make({}, catalog({ getItem: vi.fn(async () => null) })).execute({ contentId: 'plex:404', deviceId: 'fleet:phone' });
    expect(r.context).toMatchObject({ collectionKey: 'plex:404', resolved: false });
  });

  it('a failing lookup is logged and treated as no answer', async () => {
    quiet.warn.mockClear();
    const c = catalog({
      getItem: vi.fn(async () => { throw new Error('plex down'); }),
      progressNamespace: vi.fn(async () => { throw new Error('plex down'); }),
    });
    const r = await make({}, c).execute({ contentId: 'plex:643861', deviceId: 'fleet:phone' });
    expect(r.context).toMatchObject({ collectionKey: 'plex:643861', libraryId: null, contentClass: 'screen' });
    expect(quiet.warn).toHaveBeenCalledWith('playback.settings.item_lookup_failed', expect.objectContaining({ contentId: 'plex:643861' }));
  });

  it('falls back to resolve(contentId) when the prefix names no source', async () => {
    const c = catalog({ resolveSource: vi.fn(() => null), resolve: vi.fn(() => ({ source: 'plex', localId: '643861' })) });
    const r = await make({}, c).execute({ contentId: 'plex:643861', deviceId: 'fleet:phone' });
    expect(c.resolve).toHaveBeenCalledWith('plex:643861');
    expect(r.context.collectionKey).toBe('plex:643800');
  });

  it('refuses a missing content id', async () => {
    await expect(make().execute({ contentId: '', deviceId: 'fleet:phone' })).rejects.toThrow(ValidationError);
  });

  it('a driving memory is read under drive and beats the drive default', async () => {
    const uc = make({ collections: { 'plex:643800': { default: { playbackRate: 2 }, drive: { playbackRate: 1.5, quality: '240' } } } });
    const r = await uc.execute({ contentId: 'plex:643861', deviceId: 'fleet:phone', intent: 'drive' });
    expect(r.settings.playbackRate).toEqual({ value: 1.5, source: 'remembered' });
    expect(r.settings.quality).toMatchObject({ value: '240', source: 'remembered' });
  });

  it('passes explicit values through, normalized', async () => {
    const r = await make().execute({ contentId: 'plex:643861', deviceId: 'fleet:phone', explicit: { playbackRate: '1.5', quality: '240p' }, network: 'metered' });
    expect(r.settings.playbackRate).toEqual({ value: 1.5, source: 'explicit' });
    expect(r.settings.quality).toMatchObject({ value: '240', source: 'explicit', capped: false });
  });

  it('refuses a bad explicit value', async () => {
    await expect(make().execute({ contentId: 'plex:643861', explicit: { playbackRate: 9 } })).rejects.toThrow(ValidationError);
    await expect(make().execute({ contentId: 'plex:643861', explicit: { quality: '4k' } })).rejects.toThrow(ValidationError);
  });

  it('an empty explicit object is no explicit choice', async () => {
    const r = await make().execute({ contentId: 'plex:643861', deviceId: 'fleet:phone', explicit: {} });
    expect(r.settings.playbackRate.source).toBe('class');
  });

  it('a bad remembered value is skipped', async () => {
    const r = await make({ collections: { 'plex:643800': { default: { playbackRate: 'fast' } } }, classDefaults: { spoken: { playbackRate: 1.25 } } })
      .execute({ contentId: 'plex:643861', deviceId: 'fleet:phone' });
    expect(r.settings.playbackRate).toEqual({ value: 1.25, source: 'personClass' });
  });

  it('refuses a content id that could reach a prototype, or has no source prefix', async () => {
    for (const contentId of ['__proto__', 'constructor', 'plex:__proto__', '__proto__:1', 'files:a/prototype/b', 'noprefix', ':42', 'plex:']) {
      await expect(make().execute({ contentId, deviceId: 'fleet:phone' }), contentId).rejects.toThrow(ValidationError);
    }
    expect(({}).default).toBeUndefined();
  });

  it('ignores memory inherited from a prototype', async () => {
    const doc = { collections: Object.create({ 'plex:643800': { default: { playbackRate: 2 } } }) };
    const r = await make(doc).execute({ contentId: 'plex:643861', deviceId: 'fleet:phone' });
    expect(r.settings.playbackRate.source).toBe('class');
  });

  it('an unreadable preferences file is logged and settings resolve without memory', async () => {
    quiet.warn.mockClear();
    const corrupt = { findPreferences: async () => { throw new InfrastructureError('bad', { code: 'CORRUPT_PREFERENCES' }); } };
    const uc = new ResolvePlaybackSettings({ contentCatalog: catalog(), preferenceRepository: corrupt, contextPolicy: policy, viewerDirectory: viewers, logger: quiet });
    const r = await uc.execute({ contentId: 'plex:643861', deviceId: 'fleet:phone' });
    expect(r.settings.playbackRate).toEqual({ value: 1, source: 'class' });
    expect(quiet.warn).toHaveBeenCalledWith('playback.settings.preferences_unreadable', expect.objectContaining({ personId: 'kc', code: 'CORRUPT_PREFERENCES' }));
  });

  it('a blank person id is no person; a padded one is trimmed', async () => {
    const blank = make({}, catalog(), { viewerDirectory: { personFor: () => '   ' } });
    expect((await blank.execute({ contentId: 'plex:643861' })).context.personId).toBeNull();
    const padded = make({}, catalog(), { viewerDirectory: { personFor: () => ' kc ' } });
    expect((await padded.execute({ contentId: 'plex:643861' })).context.personId).toBe('kc');
    const notString = make({}, catalog(), { viewerDirectory: { personFor: () => 42 } });
    expect((await notString.execute({ contentId: 'plex:643861' })).context.personId).toBeNull();
  });

  it('a list id is a short plain id, or a ValidationError', async () => {
    const r = await make().execute({ contentId: 'plex:643861', listId: 'plex/3_lectures:commute-2.a' });
    expect(r.context.collectionKey).toBe('list:plex/3_lectures:commute-2.a');
    for (const listId of [42, { id: 'x' }, 'a'.repeat(129), 'has space', 'semi;colon', 'quote"d', 'tab\t', 'ünicode']) {
      await expect(make().execute({ contentId: 'plex:643861', listId }), String(listId)).rejects.toThrow(ValidationError);
    }
    expect((await make().execute({ contentId: 'plex:643861', listId: 'a'.repeat(128) })).context.collectionKey).toBe(`list:${'a'.repeat(128)}`);
    expect((await make().execute({ contentId: 'plex:643861', listId: null })).context.collectionKey).toBe('plex:643800');
  });

  it('an unknown content class from the policy reads as screen', async () => {
    const odd = { ...policy, contentClassFor: () => 'lecture-ish' };
    const r = await make({}, catalog(), { contextPolicy: odd }).execute({ contentId: 'plex:643861', deviceId: 'fleet:phone' });
    expect(r.context.contentClass).toBe('screen');
  });

  it('with no logger given, writes nothing to the console', async () => {
    const spies = ['debug', 'info', 'warn', 'log'].map((m) => vi.spyOn(console, m).mockImplementation(() => {}));
    const uc = new ResolvePlaybackSettings({ contentCatalog: catalog({ getItem: vi.fn(async () => { throw new Error('down'); }) }), preferenceRepository: prefs({}), contextPolicy: policy, viewerDirectory: viewers });
    await uc.execute({ contentId: 'plex:643861', deviceId: 'fleet:phone' });
    for (const spy of spies) { expect(spy).not.toHaveBeenCalled(); spy.mockRestore(); }
  });
});


describe('ResolvePlaybackSettings — announced options', () => {
  const to720 = [{ id: 'auto' }, { id: '720', format: 'hls' }, { id: '480', format: 'hls' }, { id: '360', format: 'hls' }, { id: '240', format: 'hls' }, { id: 'audio', format: 'hls' }];

  it('the item options flow into the answer', async () => {
    const c = catalog({ qualityOptions: vi.fn(async () => to720) });
    const r = await make({}, c).execute({ contentId: 'plex:643861', deviceId: 'fleet:phone' });
    expect(r.options).toEqual(to720);
    expect(c.qualityOptions).toHaveBeenCalledWith(item, { source: 'plex', localId: 'plex:643861' });
  });

  it('a 720p item resolves auto for a remembered 1080', async () => {
    const c = catalog({ qualityOptions: async () => to720 });
    const uc = make({ collections: { 'plex:643800': { default: { quality: '1080' } } } }, c);
    const r = await uc.execute({ contentId: 'plex:643861', deviceId: 'fleet:phone' });
    expect(r.settings.quality).toMatchObject({ value: 'auto', requested: '1080', fitted: true, best: '720' });
  });

  it('a failing options read still resolves, unfitted', async () => {
    const c = catalog({ qualityOptions: async () => { throw new Error('down'); } });
    const uc = make({ collections: { 'plex:643800': { default: { quality: '480' } } } }, c);
    const r = await uc.execute({ contentId: 'plex:643861', deviceId: 'fleet:phone' });
    expect(r.options).toBeUndefined();
    expect(r.settings.quality.value).toBe('480');
  });
});
