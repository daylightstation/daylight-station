import { describe, it, expect } from 'vitest';
import { QueryAdapter } from './QueryAdapter.mjs';

const saved = (defs) => ({
  listQueries: () => Object.keys(defs),
  getQuery: (n) => defs[n],
});

describe('QueryAdapter.search: saved queries are household lists', () => {
  const adapter = new QueryAdapter({ savedQueryService: saved({
    dailynews: { title: 'Daily News', items: [{ source: 'freshvideo' }] },
    'scripture-bom': { items: [{ source: 'readalong' }] },
  }) });

  it('marks each hit as a list so it ranks with the household lists', async () => {
    const { items } = await adapter.search({ text: 'daily' });
    expect(items.map(i => i.id)).toEqual(['query:dailynews']);
    expect(items[0].metadata.category).toBe('list');
    expect(items[0].metadata.match).toBeUndefined();
  });

  it('vouches for a query found by its name when the title does not carry the words', async () => {
    const { items } = await adapter.search({ text: 'bom' });
    expect(items.map(i => i.id)).toEqual(['query:scripture-bom']);
    expect(items[0].metadata.match.kind).toBe('listKeyword');
  });
});
