// A /queue item for a TV episode names its show and season as content ids, so
// a screen can report them on its session's currentItem (episodeContext.mjs).
import { describe, expect, it } from 'vitest';
import { toQueueItem } from './queue.mjs';

describe('toQueueItem: episode context', () => {
  it('an episode carries showId/seasonId/showTitle/seasonTitle beside its raw parent fields', () => {
    const item = toQueueItem({
      id: 'plex:266151', source: 'plex', title: 'Hospital',
      metadata: { type: 'episode', grandparentId: '59493', parentId: '59494', grandparentTitle: 'Bluey (2018)', parentTitle: 'Season 1' },
    });
    expect(item).toMatchObject({ parentId: '59494', showId: 'plex:59493', seasonId: 'plex:59494', showTitle: 'Bluey (2018)', seasonTitle: 'Season 1' });
  });
  it('a song carries none', () => {
    const item = toQueueItem({ id: 'plex:9', source: 'plex', title: 'A song', metadata: { type: 'track', parentId: '2', grandparentId: '1' } });
    expect(item).not.toHaveProperty('showId');
    expect(item).not.toHaveProperty('seasonId');
  });
});
