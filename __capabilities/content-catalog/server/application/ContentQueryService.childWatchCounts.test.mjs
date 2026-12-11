import { describe, it, expect, vi } from 'vitest';
import { ContentQueryService } from './ContentQueryService.mjs';

// A show's seasons say how far the household is through each (2026-12-11): its
// own progress (watched = 90 %), not Plex's viewedLeafCount, over the show's
// episodes read once.
function setup({ leaves, progress }) {
  const contentCatalog = {
    search: vi.fn(),
    hasSource: () => true,
    resolveSource: (source, localId) => ({ source, localId }),
    progressNamespace: async () => 'plex/tv',
    getContainerLeaves: vi.fn(async () => leaves),
  };
  const mediaProgressMemory = { listProgress: vi.fn(async () => progress) };
  const svc = new ContentQueryService({ contentCatalog, mediaProgressMemory, logger: { debug() {}, info() {}, warn() {} } });
  return { svc, contentCatalog, mediaProgressMemory };
}

const leaf = (id, season, duration) => ({ id: `plex:${id}`, duration, metadata: { parentId: season } });

describe('ContentQueryService.childWatchCounts', () => {
  const leaves = [
    leaf(1, '10', 600), leaf(2, '10', 600), leaf(3, '10', 600), leaf(4, '10', 600),
    leaf(5, '20', 300),
    { id: 'plex:9', duration: 100, metadata: {} }, // no season: not counted
  ];
  const progress = [
    { contentId: 'plex:1', playhead: 590, duration: 600, percent: 98 },  // watched
    { contentId: 'plex:2', playhead: 540, duration: 600, percent: 90 },  // watched (the 90 % line)
    { contentId: 'plex:3', playhead: 60, duration: 600, percent: 10 },   // in progress
    { contentId: 'plex:5', playhead: 300, duration: 300, percent: 100 },
  ];

  it('counts each season: total, watched, in progress and the seconds left', async () => {
    const { svc, contentCatalog, mediaProgressMemory } = setup({ leaves, progress });
    expect(await svc.childWatchCounts('plex', '226458')).toEqual({
      'plex:10': { leafCount: 4, viewedLeafCount: 2, inProgressCount: 1, remainingSeconds: 540 + 600 },
      'plex:20': { leafCount: 1, viewedLeafCount: 1, inProgressCount: 0, remainingSeconds: 0 },
    });
    expect(contentCatalog.getContainerLeaves).toHaveBeenCalledTimes(1);
    expect(mediaProgressMemory.listProgress).toHaveBeenCalledTimes(1);
  });

  it('answers nothing when the source cannot list leaves or the read fails', async () => {
    const { svc, contentCatalog } = setup({ leaves: null, progress });
    expect(await svc.childWatchCounts('plex', '226458')).toEqual({});
    contentCatalog.getContainerLeaves.mockRejectedValueOnce(new Error('plex down'));
    expect(await svc.childWatchCounts('plex', '226458')).toEqual({});
  });
});
