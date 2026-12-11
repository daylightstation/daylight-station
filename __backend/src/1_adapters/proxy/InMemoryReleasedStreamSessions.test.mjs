import { describe, expect, it } from 'vitest';
import { InMemoryReleasedStreamSessions } from './InMemoryReleasedStreamSessions.mjs';

const ID = '0f8fad5b-d9cb-469f-a165-70867728950e';

function storeAt(start = 1_000_000, opts = {}) {
  const clock = { now: start };
  const store = new InMemoryReleasedStreamSessions({ now: () => clock.now, ...opts });
  return { store, clock };
}

describe('InMemoryReleasedStreamSessions', () => {
  it('a recorded session and its provider keys are released', () => {
    const { store } = storeAt();
    store.record(ID, { providerKeys: ['plex-uuid'] });
    expect(store.isReleased(ID)).toBe(true);
    expect(store.isReleased('plex-uuid')).toBe(true);
    expect(store.isReleased('other')).toBe(false);
  });

  it('keys are case-insensitive (a uuid may arrive in either case)', () => {
    const { store } = storeAt();
    store.record(ID.toUpperCase());
    expect(store.isReleased(ID)).toBe(true);
  });

  it('an entry expires after the retention (10 minutes)', () => {
    const { store, clock } = storeAt();
    store.record(ID);
    clock.now += 10 * 60_000 - 1;
    expect(store.isReleased(ID)).toBe(true);
    clock.now += 2;
    expect(store.isReleased(ID)).toBe(false);
  });

  it('keeps at most 500 keys, dropping the oldest', () => {
    const { store } = storeAt();
    for (let i = 0; i < 501; i += 1) store.record(`session-${String(i).padStart(4, '0')}`);
    expect(store.isReleased('session-0000')).toBe(false);
    expect(store.isReleased('session-0500')).toBe(true);
  });

  it('nothing is released for an empty key', () => {
    const { store } = storeAt();
    store.record('');
    expect(store.isReleased('')).toBe(false);
    expect(store.isReleased(null)).toBe(false);
  });
});
