import { describe, expect, it, vi } from 'vitest';
import { PlexAdapter } from './PlexAdapter.mjs';

// An episode's place in its series (spec S6): the adapter turns Plex's index,
// parentIndex, parentTitle, grandparentTitle and the season's leafCount into the
// neutral `metadata.series` block (shared/contracts/media/series.mjs).
const episode = (n, extra = {}) => ({
  ratingKey: String(1000 + n), type: 'episode', title: `Lecture ${n}`, index: n, parentIndex: 5,
  parentTitle: 'Talking With Kids', grandparentTitle: 'Sample Courses', parentRatingKey: '900', grandparentRatingKey: '800',
  duration: 600_000, Media: [{ Part: [{ id: n, key: `/library/parts/${n}/file.mp4` }] }], ...extra,
});

function setup(byKey, container) {
  const logger = { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() };
  const plex = new PlexAdapter({ host: 'http://plex.test:32400', token: 't', logger }, { httpClient: { get: vi.fn() }, logger });
  plex.client.getMetadata = vi.fn(async (key) => ({ MediaContainer: { Metadata: byKey[key] ? [byKey[key]] : [] } }));
  plex.client.getContainer = vi.fn(async () => ({ MediaContainer: container }));
  return plex;
}

describe('PlexAdapter series block', () => {
  it('an episode read alone names its series, season and the counts of both', async () => {
    const plex = setup({
      1002: episode(2),
      900: { ratingKey: '900', type: 'season', index: 5, leafCount: 31 },
      800: { ratingKey: '800', type: 'show', childCount: 5, leafCount: 116 },
    });
    const item = await plex.getItem('plex:1002');
    expect(item.metadata.series).toEqual({
      title: 'Sample Courses', season: { number: 5, title: 'Talking With Kids', of: 5 }, episode: { number: 2, of: 31 },
    });
  });

  it('a season that cannot be read leaves the episode count out, not the line', async () => {
    const plex = setup({ 1002: episode(2), 800: { ratingKey: '800', type: 'show', childCount: 5 } });
    const item = await plex.getItem('plex:1002');
    expect(item.metadata.series).toEqual({
      title: 'Sample Courses', season: { number: 5, title: 'Talking With Kids', of: 5 }, episode: { number: 2 },
    });
  });

  it("a season's episodes, listed, each know how many the season holds", async () => {
    const plex = setup({ 900: { ratingKey: '900', type: 'season' } },
      { viewGroup: 'episode', size: 3, parentIndex: 5, Metadata: [episode(1), episode(2), episode(3)] });
    const items = await plex.getList('900');
    expect(items.map((i) => i.metadata.series.episode)).toEqual([{ number: 1, of: 3 }, { number: 2, of: 3 }, { number: 3, of: 3 }]);
    expect(items[0].metadata.series.season).toEqual({ number: 5, title: 'Talking With Kids' });
  });

  it('a film and a song have none', async () => {
    const plex = setup({
      7: { ratingKey: '7', type: 'movie', title: 'A Film', Media: [{ Part: [{ id: 7, key: '/library/parts/7/f.mp4' }] }] },
      8: { ratingKey: '8', type: 'track', title: 'A Song', index: 3, parentIndex: 1, Media: [{ Part: [{ id: 8, key: '/library/parts/8/f.mp3' }] }] },
    });
    expect((await plex.getItem('plex:7')).metadata.series).toBeUndefined();
    expect((await plex.getItem('plex:8')).metadata.series).toBeUndefined();
  });

  it('an episode with no number has no series', async () => {
    const plex = setup({ 1002: episode(2, { index: undefined }) });
    expect((await plex.getItem('plex:1002')).metadata.series).toBeUndefined();
  });
});
