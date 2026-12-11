import { describe, it, expect, vi } from 'vitest';
import { RecordPlaybackChoice } from './RecordPlaybackChoice.mjs';
import { ValidationError } from '#domains/core/errors/index.mjs';

function store(initial = {}) {
  let doc = initial;
  return {
    findPreferences: async () => doc,
    savePreferences: vi.fn(async (_p, d) => { doc = d; }),
    get doc() { return doc; },
  };
}
const resolver = {
  contextFor: async ({ intent }) => ({ personId: 'kc', collectionKey: 'plex:643800', contentClass: 'spoken', intent: intent ?? 'default', libraryId: 'plex/17_lectures' }),
};
const quiet = { info: vi.fn(), debug: vi.fn(), warn: vi.fn() };
const make = (s, r = resolver) => new RecordPlaybackChoice({ preferenceRepository: s, settingsResolver: r, logger: quiet });

describe('RecordPlaybackChoice', () => {
  it('remembers a speed for this course under this intent', async () => {
    const s = store();
    await make(s).execute({ contentId: 'plex:643861', deviceId: 'fleet:phone', choice: { playbackRate: 2 } });
    expect(s.doc.collections['plex:643800'].default).toEqual({ playbackRate: 2 });
  });

  it('a choice while driving is saved under drive and leaves default alone', async () => {
    const s = store({ collections: { 'plex:643800': { default: { playbackRate: 2 } } } });
    await make(s).execute({ contentId: 'plex:643861', intent: 'drive', choice: { quality: '240p' } });
    expect(s.doc.collections['plex:643800']).toEqual({ default: { playbackRate: 2 }, drive: { quality: '240' } });
  });

  it('"for all lectures" writes the class default', async () => {
    const s = store();
    await make(s).execute({ contentId: 'plex:643861', scope: 'class', choice: { playbackRate: 1.5 } });
    expect(s.doc.classDefaults.spoken).toEqual({ playbackRate: 1.5 });
  });

  it('refuses a bad value', async () => {
    await expect(make(store()).execute({ contentId: 'plex:1', choice: { playbackRate: 9 } })).rejects.toThrow(ValidationError);
  });

  it('refuses a choice that names no setting, and writes nothing', async () => {
    const s = store();
    await expect(make(s).execute({ contentId: 'plex:1', choice: {} })).rejects.toThrow(ValidationError);
    await expect(make(s).execute({ contentId: 'plex:1', choice: { foo: 1 } })).rejects.toThrow(ValidationError);
    await expect(make(s).execute({ contentId: 'plex:1' })).rejects.toThrow(ValidationError);
    expect(s.savePreferences).not.toHaveBeenCalled();
  });

  it('refuses an unknown scope', async () => {
    const s = store();
    await expect(make(s).execute({ contentId: 'plex:1', scope: 'everything', choice: { playbackRate: 2 } })).rejects.toThrow(ValidationError);
    expect(s.savePreferences).not.toHaveBeenCalled();
  });

  it('does not change the stored document in place', async () => {
    const initial = { collections: { 'plex:643800': { default: { playbackRate: 2 } } } };
    const s = store(initial);
    await make(s).execute({ contentId: 'plex:643861', choice: { quality: '720' } });
    expect(initial.collections['plex:643800'].default).toEqual({ playbackRate: 2 });
    expect(s.doc.collections['plex:643800'].default).toEqual({ playbackRate: 2, quality: '720' });
  });

  it('with no person, saves nothing and says why', async () => {
    const noOne = { contextFor: async () => ({ personId: null, collectionKey: 'x', contentClass: 'screen', intent: 'default' }) };
    const s = store();
    const r = await make(s, noOne).execute({ contentId: 'plex:1', choice: { playbackRate: 1.5 } });
    expect(r).toEqual({ saved: false, reason: 'no-person' });
    expect(s.doc).toEqual({});
  });
});
