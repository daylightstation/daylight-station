import { describe, expect, it, vi } from 'vitest';
import { ReadTimeline } from './ReadTimeline.mjs';
import { createStay } from '../../domain/Stay.mjs';
import { createPlace } from '../../domain/Place.mjs';

const from = '2026-06-01T00:00:00.000Z';
const to = '2026-06-02T00:00:00.000Z';
const stay = (id, arrivalAt, departureAt, lat = 47, lng = -122) => createStay({ id, placeName: `Stay ${id}`, arrivalAt, departureAt, lat, lng });
const place = (id, radiusM, users = null) => createPlace({
  id, name: id, kind: 'other', lat: 47, lng: -122, radiusM, geofence: true, users, updatedAt: null,
});

function timelineWith({ stays = [], trail = [], kind = 'ok' } = {}) {
  return {
    stays: vi.fn(async () => (kind === 'ok' ? { kind, sourceKey: 'key', stays } : { kind })),
    trail: vi.fn(async () => ({ kind: 'ok', segments: trail })),
  };
}

describe('ReadTimeline', () => {
  it('keeps stays that overlap the window, in arrival order, named with the smallest matching place', async () => {
    const timeline = timelineWith({ stays: [
      stay('b', '2026-06-01T10:00:00.000Z', '2026-06-01T11:00:00.000Z'),
      stay('a', '2026-05-31T23:00:00.000Z', '2026-06-01T01:00:00.000Z', 10, 10),
      stay('gone', '2026-05-30T10:00:00.000Z', '2026-05-30T11:00:00.000Z'),
    ] });
    const places = { load: () => ({ places: [place('big', 1000), place('small', 100), place('theirs', 50, ['other'])] }) };
    const answer = await new ReadTimeline({ timeline, places }).execute({ user: 'member', from, to });
    expect(answer.stays.map((s) => [s.id, s.placeId])).toEqual([['a', null], ['b', 'small']]);
    expect(answer.trail).toEqual([]);
    expect(timeline.trail).not.toHaveBeenCalled();
  });

  it('the published history has the contract shape, with routes on request', async () => {
    const timeline = timelineWith({
      stays: [stay('1', '2026-06-01T06:00:00.000Z', '2026-06-01T07:00:00.000Z')],
      trail: [[{ at: '2026-06-01T06:00:00.000Z', lat: 47, lng: -122 }], [{ at: '2026-06-01T08:00:00.000Z', lat: 47, lng: -122 }]],
    });
    const answer = await new ReadTimeline({ timeline }).history({ username: 'member', from, to, includeRoutes: true });
    expect(answer).toEqual({
      kind: 'ok', sourceKey: 'key',
      waypoints: [{ id: '1', placeName: 'Stay 1', arrivalAt: '2026-06-01T06:00:00.000Z', departureAt: '2026-06-01T07:00:00.000Z', latitude: 47, longitude: -122 }],
      routes: [[{ at: '2026-06-01T06:00:00.000Z', latitude: 47, longitude: -122 }], [{ at: '2026-06-01T08:00:00.000Z', latitude: 47, longitude: -122 }]],
    });
  });

  it('unconfigured stays unconfigured; an outage, a failed trail or a throw is unavailable', async () => {
    expect(await new ReadTimeline({ timeline: timelineWith({ kind: 'unconfigured' }) }).history({ username: 'm', from, to }))
      .toEqual({ kind: 'unconfigured' });
    expect(await new ReadTimeline({ timeline: timelineWith({ kind: 'unavailable' }) }).execute({ user: 'm', from, to }))
      .toEqual({ kind: 'unavailable' });
    const trailDown = { stays: async () => ({ kind: 'ok', sourceKey: 'k', stays: [] }), trail: async () => ({ kind: 'unavailable' }) };
    expect(await new ReadTimeline({ timeline: trailDown }).execute({ user: 'm', from, to, includeTrail: true })).toEqual({ kind: 'unavailable' });
    const throws = { stays: async () => { throw new Error('boom'); }, trail: async () => ({}) };
    expect(await new ReadTimeline({ timeline: throws, logger: { warn() {} } }).execute({ user: 'm', from, to })).toEqual({ kind: 'unavailable' });
  });

  it('an unreadable places file still answers the stays, unnamed', async () => {
    const timeline = timelineWith({ stays: [stay('1', '2026-06-01T06:00:00.000Z', '2026-06-01T07:00:00.000Z')] });
    const places = { load: () => { throw new Error('corrupt'); } };
    const answer = await new ReadTimeline({ timeline, places, logger: { warn() {} } }).execute({ user: 'm', from, to });
    expect(answer.stays[0].placeId).toBeNull();
  });
});
