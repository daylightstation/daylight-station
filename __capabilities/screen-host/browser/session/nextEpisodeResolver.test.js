import { describe, it, expect, vi } from 'vitest';
import { createNextEpisodeResolver } from './nextEpisodeResolver.js';

const show = (ids, startIndex) => ({ startIndex, items: ids.map((n) => ({ contentId: `plex:${n}`, title: `E${n}` })) });

describe('createNextEpisodeResolver', () => {
  it("asks the show's queue begun at the episode and answers the episodes after it", async () => {
    const api = vi.fn(async () => show([100, 101, 102, 200, 201], 2));
    const resolve = createNextEpisodeResolver({ api, batch: 2 });
    const items = await resolve({ current: { contentId: 'plex:102', showId: 'plex:59493' } });
    expect(api).toHaveBeenCalledWith('api/v1/queue/plex:59493?start=plex%3A102');
    // A season finale rolls into the next season's first episode.
    expect(items.map((it) => it.contentId)).toEqual(['plex:200', 'plex:201']);
  });

  it('skips what is queued already', async () => {
    const resolve = createNextEpisodeResolver({ api: async () => show([1, 2, 3], 0) });
    const items = await resolve({ current: { contentId: 'plex:1', showId: 'plex:9' }, exclude: ['plex:2'] });
    expect(items.map((it) => it.contentId)).toEqual(['plex:3']);
  });

  it('nothing without a show, for an episode the show does not list, or when the queue cannot be read', async () => {
    expect(await createNextEpisodeResolver({ api: vi.fn() })({ current: { contentId: 'plex:1' } })).toEqual([]);
    expect(await createNextEpisodeResolver({ api: async () => show([5, 6], 0) })({ current: { contentId: 'plex:1', showId: 'plex:9' } })).toEqual([]);
    expect(await createNextEpisodeResolver({ api: async () => { throw new Error('HTTP 500'); } })({ current: { contentId: 'plex:1', showId: 'plex:9' } })).toEqual([]);
  });

  it('the last episode of a show has none', async () => {
    const resolve = createNextEpisodeResolver({ api: async () => show([1, 2, 3], 2) });
    expect(await resolve({ current: { contentId: 'plex:3', showId: 'plex:9' } })).toEqual([]);
  });
});
