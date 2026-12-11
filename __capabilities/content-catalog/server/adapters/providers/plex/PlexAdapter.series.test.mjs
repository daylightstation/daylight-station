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

  it("a show's Specials are not counted among its seasons", async () => {
    const plex = setup({
      1002: episode(2),
      900: { ratingKey: '900', type: 'season', index: 5, leafCount: 31 },
      800: { ratingKey: '800', type: 'show', childCount: 6, seasonCount: 5 },
    });
    const item = await plex.getItem('plex:1002');
    expect(item.metadata.series.season.of).toBe(5);
  });

  it("a season's episodes, listed, say how many seasons the show has, as a single read does", async () => {
    const plex = setup({
      900: { ratingKey: '900', type: 'season', parentRatingKey: '800' },
      800: { ratingKey: '800', type: 'show', childCount: 5 },
    }, { viewGroup: 'episode', size: 2, Metadata: [episode(1), episode(2)] });
    const items = await plex.getList('900');
    expect(items[1].metadata.series.season).toEqual({ number: 5, title: 'Talking With Kids', of: 5 });
  });

  it('a list that is not one whole season does not stamp its size as the season count', async () => {
    const mixed = setup({ 900: { ratingKey: '900', type: 'season' } },
      { viewGroup: 'episode', size: 2, Metadata: [episode(1), episode(2, { parentRatingKey: '901' })] });
    expect((await mixed.getList('900')).map((i) => i.metadata.series.episode)).toEqual([{ number: 1 }, { number: 2 }]);
    const windowed = setup({ 900: { ratingKey: '900', type: 'season' } },
      { viewGroup: 'episode', size: 2, totalSize: 31, Metadata: [episode(1), episode(2)] });
    expect((await windowed.getList('900')).map((i) => i.metadata.series.episode)).toEqual([{ number: 1 }, { number: 2 }]);
  });
});

// The season's count is read beside a play: it must not hold the play up, and a course's
// lectures, read one after another or together, ask Plex for it once.
describe('PlexAdapter series counts: bounded and kept', () => {
  const answer = (meta) => ({ data: { MediaContainer: { Metadata: [meta] } } });

  function realClient(onSeason) {
    const logger = { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() };
    const get = vi.fn(async (url, opts = {}) => {
      if (url.includes('/library/metadata/1002')) return answer(episode(2));
      if (url.includes('/library/metadata/1003')) return answer(episode(3));
      if (url.includes('/library/metadata/800')) return answer({ ratingKey: '800', type: 'show', childCount: 5 });
      if (url.includes('/library/metadata/900')) return onSeason(opts);
      throw new Error(`unexpected ${url}`);
    });
    const plex = new PlexAdapter({ host: 'http://plex.test:32400', token: 't', logger }, { httpClient: { get }, logger });
    const seasonReads = () => get.mock.calls.filter(([url]) => url.includes('/library/metadata/900')).length;
    return { plex, seasonReads };
  }

  it('a season read that never answers does not hold the item past its deadline', async () => {
    const { plex } = realClient(({ signal }) => new Promise((_, reject) => {
      signal?.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })));
    }));
    const started = Date.now();
    const item = await plex.getItem('plex:1002');
    expect(Date.now() - started).toBeLessThan(1500);
    expect(item.metadata.series.episode).toEqual({ number: 2 });
  });

  it('concurrent reads share one season request, and a later read uses the kept count', async () => {
    const { plex, seasonReads } = realClient(async () => answer({ ratingKey: '900', type: 'season', leafCount: 31 }));
    const [a, b] = await Promise.all([plex.getItem('plex:1002'), plex.getItem('plex:1003')]);
    expect([a.metadata.series.episode, b.metadata.series.episode]).toEqual([{ number: 2, of: 31 }, { number: 3, of: 31 }]);
    expect(seasonReads()).toBe(1);
    await plex.getItem('plex:1002');
    expect(seasonReads()).toBe(1);
  });

  it('a failed season read is not kept: the next play asks again', async () => {
    let fail = true;
    const { plex, seasonReads } = realClient(async () => {
      if (fail) throw new Error('plex down');
      return answer({ ratingKey: '900', type: 'season', leafCount: 31 });
    });
    expect((await plex.getItem('plex:1002')).metadata.series.episode).toEqual({ number: 2 });
    fail = false;
    expect((await plex.getItem('plex:1002')).metadata.series.episode).toEqual({ number: 2, of: 31 });
    expect(seasonReads()).toBe(2);
  });
});
