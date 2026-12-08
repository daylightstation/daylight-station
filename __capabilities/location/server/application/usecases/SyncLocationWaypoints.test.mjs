import { describe, expect, it, vi } from 'vitest';
import { SyncLocationWaypoints } from './SyncLocationWaypoints.mjs';
import { createStay } from '../../domain/Stay.mjs';

const stay = createStay({
  id: '1', placeName: 'Library', arrivalAt: '2026-06-01T06:00:00.000Z', departureAt: '2026-06-01T07:00:00.000Z', lat: 47, lng: -122,
});
const waypoint = {
  id: '1', placeName: 'Library', arrivalAt: '2026-06-01T06:00:00.000Z', departureAt: '2026-06-01T07:00:00.000Z', latitude: 47, longitude: -122,
};
const clock = { now: () => Date.parse('2026-06-02T12:00:00Z') };

function archiveWith(saved) {
  return { load: vi.fn(async () => saved), save: vi.fn(async () => {}) };
}

// Carried over from the retired LocationHistoryHarvester test.
describe('SyncLocationWaypoints', () => {
  it('reconciles the current account and leaves prior account history intact', async () => {
    const archive = archiveWith([{ ...waypoint, sourceKey: 'old' }, { ...waypoint, sourceKey: 'new', id: 'deleted' }]);
    const stays = vi.fn()
      .mockResolvedValueOnce({ kind: 'ok', sourceKey: 'new', stays: [stay] })
      .mockResolvedValueOnce({ kind: 'unavailable' });
    const sync = new SyncLocationWaypoints({ timeline: { stays }, archive, clock });
    expect(await sync.execute('member')).toEqual({ count: 1, status: 'success', stats: { total: 2 } });
    expect(archive.save).toHaveBeenCalledWith('member', [
      { ...waypoint, sourceKey: 'old' }, { ...waypoint, sourceKey: 'new', timezone: 'UTC' },
    ]);
    expect(await sync.execute('member')).toEqual({ count: 0, status: 'error', error: 'Location history unavailable' });
    expect(archive.save).toHaveBeenCalledTimes(1);
  });

  it('reads 30 local days by default, from the start of the oldest day', async () => {
    const stays = vi.fn().mockResolvedValue({ kind: 'ok', sourceKey: 'k', stays: [] });
    const sync = new SyncLocationWaypoints({
      timeline: { stays }, archive: archiveWith(null), clock, timezoneFor: () => 'America/Los_Angeles',
    });
    await sync.execute('member');
    expect(stays).toHaveBeenCalledWith({ user: 'member', from: '2026-05-04T07:00:00.000Z', to: '2026-06-02T12:00:00.000Z' });
  });

  it('keeps current-account waypoints outside the window, and skips an unconfigured user', async () => {
    const outside = { ...waypoint, id: 'old-day', arrivalAt: '2026-01-01T06:00:00.000Z', departureAt: '2026-01-01T07:00:00.000Z', sourceKey: 'k' };
    const archive = archiveWith([outside]);
    const sync = new SyncLocationWaypoints({
      timeline: { stays: async () => ({ kind: 'ok', sourceKey: 'k', stays: [] }) }, archive, clock,
    });
    await sync.execute('member', { days: 2 });
    expect(archive.save).toHaveBeenCalledWith('member', [outside]);
    const unconfigured = new SyncLocationWaypoints({ timeline: { stays: async () => ({ kind: 'unconfigured' }) }, archive, clock });
    expect(await unconfigured.execute('member')).toEqual({ count: 0, status: 'skipped', reason: 'unconfigured' });
  });

  it('refuses a corrupt archive and a bad lookback', async () => {
    const sync = new SyncLocationWaypoints({
      timeline: { stays: async () => ({ kind: 'ok', sourceKey: 'k', stays: [] }) }, archive: archiveWith({ not: 'a list' }), clock,
    });
    await expect(sync.execute('member')).rejects.toThrow('Invalid saved location history');
    await expect(sync.execute('member', { days: 0 })).rejects.toThrow('Invalid location history lookback');
  });

  it('runs one harvest per user at a time', async () => {
    let release;
    const stays = vi.fn()
      .mockImplementationOnce(() => new Promise((resolve) => { release = () => resolve({ kind: 'ok', sourceKey: 'k', stays: [] }); }))
      .mockResolvedValue({ kind: 'ok', sourceKey: 'k', stays: [] });
    const sync = new SyncLocationWaypoints({ timeline: { stays }, archive: archiveWith(null), clock });
    const first = sync.execute('member');
    const second = sync.execute('member');
    await new Promise((resolve) => setImmediate(resolve));
    expect(stays).toHaveBeenCalledTimes(1);
    expect(sync.status()).toEqual({ harvesting: true });
    release();
    await Promise.all([first, second]);
    expect(stays).toHaveBeenCalledTimes(2);
    expect(sync.status()).toEqual({ harvesting: false });
  });
});
