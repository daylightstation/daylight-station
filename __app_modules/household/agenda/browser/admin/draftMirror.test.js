import { describe, it, expect } from 'vitest';
import { writeDraftMirror, readDraftMirror, clearDraftMirror, mirrorDiffers, applyMirror, mirrorKey } from './draftMirror.js';

const memory = () => { const map = new Map(); return { getItem: k => map.has(k) ? map.get(k) : null, setItem: (k, v) => map.set(k, String(v)), removeItem: k => map.delete(k), map }; };
const plan = { plan_id: 'p', series_id: 's', revision: 3, week_of: '2026-12-07', state: 'published', title: 'FHE', scheduled_on: '2026-12-07', participants: [], list: { sections: [{ uid: 'a', items: [{ uid: 'i', title: 'Hymn', play: 'one' }] }] }, activity_settings: {} };

describe('draft mirror', () => {
  it('round-trips only the editable fields with the base revision', () => {
    const storage = memory();
    const draft = structuredClone(plan); draft.list.sections[0].items[0].play = 'two';
    expect(writeDraftMirror({ seriesId: 's', planId: 'p', draft, at: 1000, storage })).toBe(true);
    const mirror = readDraftMirror({ seriesId: 's', planId: 'p', storage });
    expect(mirror).toMatchObject({ baseRevision: 3, weekOf: '2026-12-07', at: 1000 });
    expect(Object.keys(mirror.content).sort()).toEqual(['activity_settings', 'list', 'participants', 'scheduled_on', 'title']);
    expect(mirrorDiffers(mirror, plan)).toBe(true);
    expect(mirrorDiffers(mirror, draft)).toBe(false);
  });
  it('lays the edits over a newer server document without touching identity or state', () => {
    const storage = memory();
    const draft = { ...structuredClone(plan), title: 'Edited' };
    writeDraftMirror({ seriesId: 's', planId: 'p', draft, storage });
    const server = { ...structuredClone(plan), revision: 5, state: 'draft' };
    const merged = applyMirror(server, readDraftMirror({ seriesId: 's', planId: 'p', storage }));
    expect(merged).toMatchObject({ title: 'Edited', revision: 5, state: 'draft', plan_id: 'p' });
  });
  it('returns null for corrupt entries and survives failing storage', () => {
    const storage = memory();
    storage.setItem(mirrorKey('s', 'p'), '{not json');
    expect(readDraftMirror({ seriesId: 's', planId: 'p', storage })).toBeNull();
    const broken = { getItem: () => { throw new Error('denied'); }, setItem: () => { throw new Error('quota'); }, removeItem: () => { throw new Error('denied'); } };
    expect(writeDraftMirror({ seriesId: 's', planId: 'p', draft: plan, storage: broken })).toBe(false);
    expect(readDraftMirror({ seriesId: 's', planId: 'p', storage: broken })).toBeNull();
    expect(() => clearDraftMirror({ seriesId: 's', planId: 'p', storage: broken })).not.toThrow();
  });
});
