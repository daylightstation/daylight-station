import { describe, expect, it, vi } from 'vitest';
import { HomeAssistantPresenceWitness } from './HomeAssistantPresenceWitness.mjs';

const tracker = 'device_tracker.member_phone';
const reading = (over = {}) => ({
  entityId: tracker, state: 'home', lastChanged: '2026-12-08T10:00:00.000Z', lastUpdated: '2026-12-08T10:00:00.000Z',
  attributes: { latitude: 47.6, longitude: -122.3, battery_level: 80 }, ...over,
});

function witness(getState) {
  return new HomeAssistantPresenceWitness({
    trackerFor: (user) => (user === 'member' ? tracker : null),
    gateway: () => ({ getState }),
    logger: { debug: vi.fn() },
  });
}

describe('HomeAssistantPresenceWitness', () => {
  it('a user without a tracker has no witness', async () => {
    expect(await witness(vi.fn()).lastMovedAt({ user: 'other' })).toEqual({ kind: 'none' });
  });

  it('no gateway or an unreadable tracker is unknown', async () => {
    const none = new HomeAssistantPresenceWitness({ trackerFor: () => tracker, gateway: () => null });
    expect(await none.lastMovedAt({ user: 'member' })).toEqual({ kind: 'unknown' });
    expect(await witness(vi.fn().mockResolvedValue(null)).lastMovedAt({ user: 'member' })).toEqual({ kind: 'unknown' });
    expect(await witness(vi.fn().mockRejectedValue(new Error('down'))).lastMovedAt({ user: 'member' })).toEqual({ kind: 'unknown' });
  });

  it('a state change counts as movement', async () => {
    const w = witness(vi.fn().mockResolvedValue(reading()));
    expect(await w.lastMovedAt({ user: 'member' })).toEqual({ kind: 'moved', movedAt: '2026-12-08T10:00:00.000Z' });
  });

  it('a battery update at the same place is not movement; a new position is', async () => {
    const getState = vi.fn()
      .mockResolvedValueOnce(reading())
      .mockResolvedValueOnce(reading({ lastUpdated: '2026-12-08T12:00:00.000Z', attributes: { latitude: 47.6, longitude: -122.3, battery_level: 60 } }))
      .mockResolvedValueOnce(reading({ lastUpdated: '2026-12-08T13:00:00.000Z', attributes: { latitude: 47.62, longitude: -122.3 } }));
    const w = witness(getState);
    await w.lastMovedAt({ user: 'member' });
    expect((await w.lastMovedAt({ user: 'member' })).movedAt).toBe('2026-12-08T10:00:00.000Z');
    expect((await w.lastMovedAt({ user: 'member' })).movedAt).toBe('2026-12-08T13:00:00.000Z');
  });
});
