import { describe, expect, it } from 'vitest';
import { ManagePlaces, MIRROR_MIN_INTERVAL_MS, MIRROR_SETTLE_MS } from './ManagePlaces.mjs';
import { createMemoryLocationStore } from '../../adapters/MemoryLocationStore.mjs';

/** A scheduler driven by a fake clock. */
function fakeTime(start = Date.parse('2026-12-08T18:00:00.000Z')) {
  let now = start;
  let jobs = [];
  return {
    clock: { now: () => now },
    scheduler: {
      after(delayMs, task) {
        const job = { at: now + delayMs, task };
        jobs.push(job);
        return () => { jobs = jobs.filter((other) => other !== job); };
      },
    },
    async advance(ms) {
      const end = now + ms;
      for (;;) {
        const due = jobs.filter((job) => job.at <= end).sort((a, b) => a.at - b.at)[0];
        if (!due) break;
        jobs = jobs.filter((job) => job !== due);
        now = due.at;
        due.task();
        for (let i = 0; i < 5; i += 1) await new Promise((resolve) => setImmediate(resolve));
      }
      now = end;
    },
    pending: () => jobs.length,
  };
}

function memoryPlaces() {
  let document = { revision: 0, places: [], retired: {} };
  return {
    load: () => structuredClone(document),
    save: (next) => { document = structuredClone(next); },
    peek: () => document,
  };
}

function setup({ users = ['member', 'kid'] } = {}) {
  const time = fakeTime();
  const places = memoryPlaces();
  const memory = createMemoryLocationStore();
  const manage = new ManagePlaces({
    places, timeline: memory.timeline, scheduler: time.scheduler, clock: time.clock,
    listUsers: () => users, logger: { info() {}, warn() {} },
  });
  return { time, places, memory, manage };
}

const home = { name: 'Home', kind: 'home', lat: 47.6, lng: -122.3, radiusM: 150, geofence: true };

describe('ManagePlaces', () => {
  it('creates home under the fixed id, a second home is a conflict, and home cannot be deleted', () => {
    const { manage } = setup();
    expect(manage.create(home)).toMatchObject({ kind: 'created', place: { id: 'home', name: 'Home', radiusM: 150 } });
    expect(manage.create(home)).toEqual({ kind: 'conflict', reason: 'home_exists' });
    expect(manage.remove('home')).toEqual({ kind: 'protected' });
    expect(manage.update('home', { kind: 'gym' })).toMatchObject({ kind: 'invalid', reason: 'home_kind_fixed' });
  });

  it('names ids from the place name and keeps them unique', () => {
    const { manage } = setup();
    expect(manage.create({ ...home, name: 'Lincoln Elementary', kind: 'school' }).place.id).toBe('lincoln-elementary');
    expect(manage.create({ ...home, name: 'Lincoln Elementary', kind: 'school' }).place.id).toBe('lincoln-elementary-2');
    expect(manage.create({ ...home, name: 'X', radiusM: 10 })).toMatchObject({ kind: 'invalid', field: 'radiusM' });
  });

  it('the phone list holds only its places with a geofence, without the store ids', () => {
    const { manage } = setup();
    manage.create(home);
    manage.create({ ...home, kind: 'gym', name: 'Gym', geofence: false });
    manage.create({ ...home, kind: 'school', name: 'School', users: ['kid'] });
    expect(manage.list({ forUser: 'member' }).places.map((p) => p.id)).toEqual(['home']);
    expect(manage.list({ forUser: 'kid' }).places.map((p) => p.id)).toEqual(['home', 'school']);
    expect(manage.list().places).toHaveLength(3);
    expect(manage.list().places[0]).not.toHaveProperty('mirror');
    expect(manage.list().revision).toBe(3);
  });

  it('20 edits in a minute cost one mirror per user, 60 s after the last edit', async () => {
    const { manage, memory, time } = setup({ users: ['member'] });
    manage.create(home);
    for (let n = 0; n < 19; n += 1) {
      await time.advance(3000);
      manage.update('home', { radiusM: 100 + n });
    }
    expect(memory.data.mirrorCalls).toHaveLength(0);
    await time.advance(MIRROR_SETTLE_MS - 1);
    expect(memory.data.mirrorCalls).toHaveLength(0);
    await time.advance(1);
    expect(memory.data.mirrorCalls).toEqual([{ user: 'member', places: ['home'], retiredIds: [] }]);
    await time.advance(60 * 60 * 1000);
    expect(memory.data.mirrorCalls).toHaveLength(1);
  });

  it('a later edit waits for the 10 minute spacing, and the store id is saved', async () => {
    const { manage, memory, time, places } = setup({ users: ['member'] });
    manage.create(home);
    await time.advance(MIRROR_SETTLE_MS);
    expect(places.peek().places[0].mirror).toEqual({ member: '1' });
    manage.update('home', { name: 'House' });
    await time.advance(MIRROR_SETTLE_MS);
    expect(memory.data.mirrorCalls).toHaveLength(1);
    await time.advance(MIRROR_MIN_INTERVAL_MS - 2 * MIRROR_SETTLE_MS);
    expect(memory.data.mirrorCalls).toHaveLength(1);
    await time.advance(MIRROR_SETTLE_MS);
    expect(memory.data.mirrorCalls).toHaveLength(2);
    expect(memory.data.mirrors.get('member').get('1').name).toBe('House');
  });

  it('a deleted place leaves its store copy to be removed, then forgets it', async () => {
    const { manage, memory, time, places } = setup({ users: ['member'] });
    manage.create({ ...home, kind: 'gym', name: 'Gym' });
    await time.advance(MIRROR_SETTLE_MS);
    manage.remove('gym');
    expect(places.peek().retired).toEqual({ member: ['1'] });
    await time.advance(MIRROR_MIN_INTERVAL_MS);
    expect(memory.data.mirrorCalls.at(-1)).toEqual({ user: 'member', places: [], retiredIds: ['1'] });
    expect(places.peek().retired).toEqual({});
    expect(memory.data.mirrors.get('member').size).toBe(0);
  });

  it('a user taken off a place has their copy retired', async () => {
    const { manage, time, places } = setup();
    manage.create({ ...home, kind: 'school', name: 'School' });
    await time.advance(MIRROR_SETTLE_MS);
    const ids = places.peek().places[0].mirror;
    manage.update('school', { users: ['kid'] });
    expect(places.peek().retired).toEqual({ member: [ids.member] });
    expect(places.peek().places[0].mirror).toEqual({ kid: ids.kid });
  });

  it('a store outage tries again later; an unconfigured store does not', async () => {
    const { manage, memory, time } = setup({ users: ['member'] });
    memory.data.outage = { kind: 'unavailable', retryAfterSeconds: 60 };
    manage.create(home);
    await time.advance(MIRROR_SETTLE_MS);
    expect(memory.data.mirrorCalls).toHaveLength(1);
    memory.data.outage = null;
    await time.advance(MIRROR_MIN_INTERVAL_MS);
    expect(memory.data.mirrorCalls).toHaveLength(2);

    const other = setup({ users: ['member'] });
    other.memory.data.unconfigured.add('member');
    other.manage.create(home);
    await other.time.advance(MIRROR_SETTLE_MS);
    expect(other.time.pending()).toBe(0);
  });
});
