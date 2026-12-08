import { describe, it, expect } from 'vitest';
import { listLaunchOf, withQueuedPlayContext } from './queuedPlayContext.mjs';

describe('listLaunchOf', () => {
  it.each([
    ['query:tabernacle-songs', { kind: 'query', id: 'query:tabernacle-songs', name: null }],
    ['menu:fhe', { kind: 'menu', id: 'menu:fhe', name: null }],
    ['program:christmas-music', { kind: 'program', id: 'program:christmas-music', name: null }],
    ['watchlist:bible', { kind: 'watchlist', id: 'watchlist:bible', name: null }],
    ['list:menu:fhe', { kind: 'menu', id: 'menu:fhe', name: null }],
  ])('%s is a household list', (id, launch) => {
    expect(listLaunchOf(id)).toEqual(launch);
  });
  it.each(['plex:674496', 'files:audio/x', '', null, 'query:'])('%s is not', (id) => {
    expect(listLaunchOf(id)).toBeNull();
  });
});

describe('withQueuedPlayContext', () => {
  const launch = listLaunchOf('query:tabernacle-songs');
  it('says the item was queued from the list', () => {
    expect(withQueuedPlayContext({ id: 'plex:1#2' }, launch)).toEqual({
      id: 'plex:1#2', playContext: { initiation: 'queue', launchedFrom: { kind: 'query', id: 'query:tabernacle-songs', name: null } },
    });
  });
  it('keeps a context the item already has, and leaves plain containers alone', () => {
    const own = { id: 'plex:1', playContext: { surface: 'fitness' } };
    expect(withQueuedPlayContext(own, launch)).toBe(own);
    const item = { id: 'plex:1' };
    expect(withQueuedPlayContext(item, null)).toBe(item);
  });
});
