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

const ids = (r) => r.items.map(x => x.id);
const kind = (r, id) => r.items.find(x => x.id === id)?.metadata?.match?.kind;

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

  it('lists a list named by the words before one that only holds an entry with them', async () => {
    const { a } = makeAdapter();
    const r = ids(await a.search({ text: 'kids' }));
    expect(r.indexOf('menu:kids')).toBeLessThan(r.indexOf('watchlist:parenting'));
  });

  it('never asks the registry (no network for a thumbnail)', async () => {
    const { a, resolve } = makeAdapter();
    await a.search({ text: 'come follow me' });
    expect(resolve).not.toHaveBeenCalled();
  });

  it('answers under 2 characters with nothing', async () => {
    const { a } = makeAdapter();
    expect(await a.search({ text: 'c' })).toEqual({ items: [], total: 0 });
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

  it('marks a list whose dated entries are all past as ended, and a current one not', async () => {
    const a = new ListAdapter({ dataPath: '/fake', registry: { resolve: vi.fn() }, now: () => new Date('2026-12-07T12:00:00Z') });
    const dated = (title, skips) => ({ title, metadata: {}, sections: [{ items: skips.map((d, i) => ({ title: `Week ${i}`, skip_after: d, play: { contentId: 'plex:1' } })) }] });
    a._listCache.set('watchlists:comefollowme2025', { mtime: 1, data: dated('Come Follow Me 2025', ['2025-05-04', '2025-12-28']) });
    a._listCache.set('watchlists:scriptures2026', { mtime: 1, data: dated('Come Follow Me 2026', ['2026-01-11', '2026-12-20']) });
    a._listCache.set('watchlists:parenting', { mtime: 1, data: list('Parenting', ['Come follow me talk']) });
    const r = await a.search({ text: 'come follow me' });
    const ended = (id) => r.items.find(x => x.id === id)?.metadata?.listEnded === true;
    expect(ended('watchlist:comefollowme2025')).toBe(true);
    expect(ended('watchlist:scriptures2026')).toBe(false);
  });

  it('keeps only a few lists found by an entry when a list is named outright', async () => {
    const a = new ListAdapter({ dataPath: '/fake', registry: { resolve: vi.fn() } });
    a._listCache.set('watchlists:scriptures2026', { mtime: 1, data: list('Come Follow Me 2026', ['Moses 1']) });
    a._listCache.set('watchlists:comefollowme2025', { mtime: 1, data: list('Old plan', ['Come Follow Me week 1']) });
    a._listCache.set('watchlists:parenting', { mtime: 1, data: list('Parenting', ['Come Follow Me family night']) });
    a._listCache.set('programs:morning-program', { mtime: 1, data: list('Morning Program', ['Come Follow Me']) });
    a._listCache.set('menus:bible', { mtime: 1, data: list('Bible', ['Come Follow Me']) });
    a._listCache.set('menus:kids', { mtime: 1, data: list('Kids', ['Come Follow Me for kids']) });
    const r = await a.search({ text: 'come follow me' });
    expect(r.items[0].id).toBe('watchlist:scriptures2026');
    expect(r.items.filter(x => x.metadata?.match?.kind === 'listItem')).toHaveLength(2);
  });
});

describe('ListAdapter search capabilities', () => {
  it('declares a text search, so the query service asks it (an undeclared source is skipped)', () => {
    const { a } = makeAdapter();
    expect(a.getSearchCapabilities().canonical).toContain('text');
  });

  it('answers a text search routed through the query service', async () => {
    const { ContentQueryService } = await import('../../../application/ContentQueryService.mjs');
    const { RegistryContentCatalogGateway } = await import('../../RegistryContentCatalogGateway.mjs');
    const { a } = makeAdapter();
    // The real gateway answers which query keys the list source takes.
    const gateway = new RegistryContentCatalogGateway({ registry: { get: (n) => (n === 'list' ? a : null) } });
    const contentCatalog = {
      hasSource: () => true,
      sourcesFor: () => ['list'],
      searchCapabilities: (n) => gateway.searchCapabilities(n),
      queryMappings: () => ({}),
      parseDirectReference: () => null,
      search: (_n, q) => a.search(q),   // the adapter's own answer, unwrapped
    };
    const service = new ContentQueryService({ contentCatalog, logger: { debug() {}, info() {}, warn() {} } });
    const r = await service.search({ source: 'list', text: 'kids' });
    expect(r.items.map(x => x.id)).toContain('menu:kids');
  });
});
