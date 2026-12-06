// Household list search: what a person types should find their watchlists, programs
// and menus by title, name, declared keyword, or an entry inside - from memory, with
// no registry (network) call, and with list-title hits left to the relevance scorer.
import { describe, it, expect, vi } from 'vitest';

const FILES = {
  watchlists: ['scriptures2026', 'comefollowme2025', 'parenting'],
  programs: ['morning-program'],
  menus: ['bible', 'kids'],
  queries: [],
};
vi.mock('#system/utils/FileIO.mjs', () => ({
  dirExists: vi.fn(() => true),
  listEntries: vi.fn((dir) => (FILES[dir.split('/').pop()] || []).map(n => `${n}.yml`)),
  fileExists: vi.fn(() => true),
  loadYaml: vi.fn(() => null),
  getStats: vi.fn(() => ({ mtimeMs: 1 })),
}));

const { ListAdapter } = await import('./ListAdapter.mjs');

const list = (title, items, metadata = {}) => ({
  title, metadata, sections: [{ items: items.map(t => ({ title: t, play: { contentId: 'plex:1' } })) }],
});

function makeAdapter() {
  const resolve = vi.fn(() => { throw new Error('search must not touch the registry'); });
  const a = new ListAdapter({ dataPath: '/fake', registry: { resolve } });
  const put = (type, name, data) => a._listCache.set(`${type}:${name}`, { mtime: 1, data });
  put('watchlists', 'scriptures2026', list('Come Follow Me 2026 — Old Testament', ['Moses 1', 'Abraham 3'], { keywords: ['cfm', 'scripture study'] }));
  put('watchlists', 'comefollowme2025', list('comefollowme2025', ['Isaiah 1']));
  put('watchlists', 'parenting', list('Parenting', ['Talk to your kids']));
  put('programs', 'morning-program', list('Morning Program', ['Daily News']));
  put('menus', 'bible', list('Bible', ['Genesis', 'The Star of Bethlehem']));
  put('menus', 'kids', list('Kids', ['Bluey']));
  return { a, resolve };
}

const ids = (r) => r.map(x => x.id);
const kind = (r, id) => r.find(x => x.id === id)?.metadata?.match?.kind;

describe('ListAdapter.search', () => {
  it('finds a watchlist by its title words, left to the scorer (no match kind)', async () => {
    const { a } = makeAdapter();
    const r = await a.search({ text: 'come follow me' });
    expect(ids(r)).toContain('watchlist:scriptures2026');
    expect(kind(r, 'watchlist:scriptures2026')).toBeUndefined();
  });

  it('finds a list by the words of its file name when its title does not carry them', async () => {
    const { a } = makeAdapter();
    const r = await a.search({ text: 'morning' });
    expect(ids(r)).toContain('program:morning-program');
    const r2 = await a.search({ text: 'follow me 2025' });
    expect(ids(r2)).toContain('watchlist:comefollowme2025');
  });

  it('finds a list by a declared keyword and vouches for it', async () => {
    const { a } = makeAdapter();
    const r = await a.search({ text: 'cfm' });
    expect(ids(r)).toContain('watchlist:scriptures2026');
    expect(kind(r, 'watchlist:scriptures2026')).toBe('listKeyword');
  });

  it('finds a list by an entry inside it, as a weaker listItem match', async () => {
    const { a } = makeAdapter();
    const r = await a.search({ text: 'moses' });
    expect(kind(r, 'watchlist:scriptures2026')).toBe('listItem');
  });

  it('does not match entries on part of a word or on scattered words', async () => {
    const { a } = makeAdapter();
    expect(ids(await a.search({ text: 'ose' }))).not.toContain('watchlist:scriptures2026');
    expect(ids(await a.search({ text: 'abraham moses' }))).not.toContain('watchlist:scriptures2026');
  });

  it('rates a list it found by entry only when every word is a whole word of one entry', async () => {
    const { a } = makeAdapter();
    expect(kind(await a.search({ text: 'the star' }), 'menu:bible')).toBe('listItem');
    expect(ids(await a.search({ text: 'the sta' }))).not.toContain('menu:bible');
  });

  it('returns each list once, even when title, keyword and entry all match', async () => {
    const { a } = makeAdapter();
    const r = await a.search({ text: 'scripture' });
    expect(ids(r).filter(i => i === 'watchlist:scriptures2026')).toHaveLength(1);
  });

  it('lists watchlists before programs before menus', async () => {
    const { a } = makeAdapter();
    const r = ids(await a.search({ text: 'kids' }));
    expect(r.indexOf('watchlist:parenting')).toBeLessThan(r.indexOf('menu:kids'));
  });

  it('never asks the registry (no network for a thumbnail)', async () => {
    const { a, resolve } = makeAdapter();
    await a.search({ text: 'come follow me' });
    expect(resolve).not.toHaveBeenCalled();
  });

  it('answers under 2 characters with nothing', async () => {
    const { a } = makeAdapter();
    expect(await a.search({ text: 'c' })).toEqual([]);
  });

  it('answers from a prebuilt index: no directory or file reads once prepared', async () => {
    const { a } = makeAdapter();
    const io = await import('#system/utils/FileIO.mjs');
    await a.prepareSearch();
    for (const fn of Object.values(io)) fn.mockClear?.();
    const r = await a.search({ text: 'come follow me' });
    expect(ids(r)).toContain('watchlist:scriptures2026');
    for (const fn of Object.values(io)) expect(fn).not.toHaveBeenCalled();
  });

  it('picks up an edited list after the index goes stale, without making the search wait', async () => {
    const { a } = makeAdapter();
    await a.prepareSearch();
    a._listCache.set('menus:kids', { mtime: 1, data: list('Kids', ['Bluey', 'Zorblax']) });
    expect(kind(await a.search({ text: 'zorblax' }), 'menu:kids')).toBeUndefined(); // served from the old index
    a._searchIndexBuiltAt = 0;                                                      // now stale
    await a.search({ text: 'zorblax' });                                            // triggers the background rebuild
    await a.prepareSearch();
    expect(kind(await a.search({ text: 'zorblax' }), 'menu:kids')).toBe('listItem');
  });
});
