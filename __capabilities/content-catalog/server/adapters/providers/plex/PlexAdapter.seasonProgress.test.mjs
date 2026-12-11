import { describe, expect, it, vi } from 'vitest';
import { PlexAdapter } from './PlexAdapter.mjs';
import { toListItem } from '../../../api/list.mjs';

/**
 * A show's page on the phone lists its seasons, each with its Plex summary and
 * how far the household is through it (2026-12-11). The summary comes with the
 * show's children; the episodes the progress is counted over come from ONE
 * allLeaves read of the show, not one read per season.
 */
function plexWith(routes) {
  const logger = { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() };
  const calls = [];
  const httpClient = {
    get: vi.fn(async (url) => {
      const { pathname } = new URL(url);
      calls.push(pathname);
      const hit = routes.find(([path]) => pathname === path);
      return { status: 200, data: hit ? hit[1] : { MediaContainer: { size: 0 } } };
    }),
    put: vi.fn(), post: vi.fn(),
  };
  const adapter = new PlexAdapter({ host: 'http://plex.test:32400', token: 't', logger }, { httpClient, logger });
  return { adapter, calls };
}

const SHOW_META = { MediaContainer: { Metadata: [{ ratingKey: '226458', type: 'show', title: 'Finlayson-Fife Courses' }] } };
const SEASONS = { MediaContainer: { size: 2, viewGroup: 'season', Metadata: [
  { ratingKey: '226459', type: 'season', title: 'Strengthen Your Relationship', parentTitle: 'Finlayson-Fife Courses',
    parentRatingKey: '226458', summary: 'Eight lessons on intimacy.', leafCount: 8, viewedLeafCount: 1 },
  { ratingKey: '226470', type: 'season', title: 'Season 2', parentTitle: 'Finlayson-Fife Courses',
    parentRatingKey: '226458', summary: '', leafCount: 3 },
] } };
const LEAVES = { MediaContainer: { size: 2, Metadata: [
  { ratingKey: '226460', type: 'episode', title: 'One', parentRatingKey: '226459', grandparentRatingKey: '226458',
    duration: 3_375_000, Media: [{ Part: [{ id: 1, key: '/library/parts/1/file.mp4' }] }] },
  { ratingKey: '226471', type: 'episode', title: 'Two', parentRatingKey: '226470', grandparentRatingKey: '226458',
    duration: 600_000, viewOffset: 60_000, Media: [{ Part: [{ id: 2, key: '/library/parts/2/file.mp4' }] }] },
] } };

describe('Plex seasons carry their summary', () => {
  it('a season listed under its show has its summary; an empty one has none', async () => {
    const { adapter } = plexWith([['/library/metadata/226458', SHOW_META], ['/library/metadata/226458/children', SEASONS]]);
    const [first, second] = await adapter.getList('226458');
    expect(first.metadata.summary).toBe('Eight lessons on intimacy.');
    expect(toListItem(first).summary).toBe('Eight lessons on intimacy.');
    expect(toListItem(second).summary).toBeUndefined();
  });

  it('a show in a library listing gets no summary (a whole section stays small)', () => {
    const { adapter } = plexWith([]);
    expect(adapter._toListableItem({ ratingKey: '1', type: 'show', title: 'S', summary: 'long' }).metadata.summary).toBeUndefined();
  });
});

describe('PlexAdapter.getContainerLeaves', () => {
  it('reads every episode of a show in one allLeaves call, each naming its season', async () => {
    const { adapter, calls } = plexWith([['/library/metadata/226458/allLeaves', LEAVES]]);
    const leaves = await adapter.getContainerLeaves('plex:226458');
    expect(calls).toEqual(['/library/metadata/226458/allLeaves']);
    expect(leaves.map((leaf) => [leaf.id, leaf.metadata.parentId, leaf.duration])).toEqual([
      ['plex:226460', '226459', 3375],
      ['plex:226471', '226470', 600],
    ]);
  });

  it('answers null for an id that is not a rating key, and for a failed read', async () => {
    const { adapter, calls } = plexWith([]);
    expect(await adapter.getContainerLeaves('library/sections/6/all')).toBeNull();
    expect(calls).toEqual([]);
    adapter.client.getContainer = vi.fn().mockRejectedValue(new Error('plex down'));
    expect(await adapter.getContainerLeaves('226458')).toBeNull();
  });
});
