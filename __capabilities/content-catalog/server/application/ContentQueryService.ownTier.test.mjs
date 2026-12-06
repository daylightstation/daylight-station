/**
 * The household's own content (list, query) is searched and streamed ahead of every
 * other source, and its results are tagged `tier: 'own'`, so the client can show it
 * first without waiting on a slow library.
 */
import { describe, it, expect, vi } from 'vitest';
import { ContentQueryService } from './ContentQueryService.mjs';

function setup(sources, impl) {
  const contentCatalog = {
    hasSource: (s) => sources.includes(s),
    sourcesFor: () => sources,
    searchCapabilities: () => ({ canonical: ['text'], specific: [] }),
    queryMappings: () => ({}),
    parseDirectReference: () => null,
    search: vi.fn(impl),
  };
  return new ContentQueryService({ contentCatalog, logger: { debug() {}, info() {}, warn() {} } });
}

describe('ContentQueryService.searchStream: own tier first', () => {
  it('lists own sources first in pending and streams a list hit before a slow plex answer', async () => {
    const svc = setup(['plex', 'list'], async (source) => {
      if (source === 'plex') { await new Promise(r => setTimeout(r, 40)); return { items: [{ id: 'plex:1', title: 'Come Follow Me', source: 'plex', metadata: {} }] }; }
      return { items: [{ id: 'watchlist:cfm', title: 'Come Follow Me', source: 'list', metadata: { category: 'list' } }] };
    });
    const events = [];
    for await (const ev of svc.searchStream({ text: 'come follow me' })) events.push(ev);
    expect(events[0].sources).toEqual(['list', 'plex']);
    const results = events.filter(e => e.event === 'results');
    expect(results[0].source).toBe('list');
    expect(results[0].tier).toBe('own');
    expect(results[1].tier).toBeUndefined();
    expect(results[0].items[0].score).toBeGreaterThan(results[1].items[0].score);
  });
});
