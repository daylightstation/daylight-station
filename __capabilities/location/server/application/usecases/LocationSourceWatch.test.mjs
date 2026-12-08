import { describe, expect, it, vi } from 'vitest';
import { LocationSourceWatch } from './LocationSourceWatch.mjs';
import { createMemoryLocationStore } from '../../adapters/MemoryLocationStore.mjs';
import { HarvesterHealthSourceSink } from '../../adapters/HarvesterHealthSourceSink.mjs';
import { SystemClock } from '../../adapters/SystemClock.mjs';
import { HarvesterHealthMonitor } from '#apps/harvester/HarvesterHealthMonitor.mjs';

const HOUR = 60 * 60 * 1000;
const START = Date.parse('2026-12-08T20:00:00.000Z');

function setup({ witnessReading = { kind: 'moved', movedAt: null }, heartbeat = false } = {}) {
  let nowMs = START;
  const clock = new SystemClock({ now: () => nowMs });
  const store = createMemoryLocationStore();
  let state = null;
  const sendPush = vi.fn().mockResolvedValue();
  const monitor = new HarvesterHealthMonitor({
    store: { load: () => state, save: (value) => { state = structuredClone(value); } },
    sendPush, now: () => new Date(nowMs), timezone: 'America/Los_Angeles',
    subjectNameFor: (id) => (id === 'location-member' ? 'Member' : null),
    logger: { warn: vi.fn(), info: vi.fn() },
  });
  const witness = { lastMovedAt: vi.fn(async () => witnessReading) };
  const watch = new LocationSourceWatch({
    timeline: store.timeline, witness,
    sink: new HarvesterHealthSourceSink({ record: (event) => monitor.record(event) }),
    clock, listUsers: () => ['member'], heartbeatExpected: () => heartbeat,
    logger: { info: vi.fn(), warn: vi.fn() },
  });
  return {
    watch, store, sendPush, witness, monitor,
    at: (ms) => new Date(ms).toISOString(),
    advance: (ms) => { nowMs += ms; },
    now: () => nowMs,
    setWitness: (reading) => { witness.lastMovedAt.mockResolvedValue(reading); },
  };
}

describe('LocationSourceWatch', () => {
  it('gap and the witness moved: one stale push naming the person and the last point', async () => {
    const t = setup();
    t.store.data.add('member', [{ id: 'p1', at: t.at(START - 4 * HOUR) }]);
    t.setWitness({ kind: 'moved', movedAt: t.at(START - HOUR) });
    expect(await t.watch.run()).toEqual({ member: 'gap' });
    await t.watch.run();
    expect(t.sendPush).toHaveBeenCalledTimes(1);
    const push = t.sendPush.mock.calls[0][0];
    expect(push.title).toBe('⚠️ Phone location for Member stopped reporting');
    expect(push.message).toBe('Last point 8:00 AM.');
    expect((await t.monitor.report())['location-member']).toMatchObject({ status: 'stale', latestAt: t.at(START - 4 * HOUR) });
  });

  it('gap but the witness is still (at home, not moving): nothing', async () => {
    const t = setup();
    t.store.data.add('member', [{ id: 'p1', at: t.at(START - 5 * HOUR) }]);
    t.setWitness({ kind: 'moved', movedAt: t.at(START - 9 * HOUR) });
    expect(await t.watch.run()).toEqual({ member: 'ok' });
    expect(t.sendPush).not.toHaveBeenCalled();
  });

  it('24 h of silence pushes even with a still witness', async () => {
    const t = setup();
    t.store.data.add('member', [{ id: 'p1', at: t.at(START - 25 * HOUR) }]);
    t.setWitness({ kind: 'moved', movedAt: t.at(START - 30 * HOUR) });
    await t.watch.run();
    expect(t.sendPush).toHaveBeenCalledTimes(1);
    expect(t.sendPush.mock.calls[0][0].message).toBe('Last point Mon Dec 7, 11:00 AM.');
  });

  it('points resume: one recovered push', async () => {
    const t = setup();
    t.store.data.add('member', [{ id: 'p1', at: t.at(START - 4 * HOUR) }]);
    t.setWitness({ kind: 'moved', movedAt: t.at(START - HOUR) });
    await t.watch.run();
    t.advance(15 * 60 * 1000);
    t.store.data.add('member', [{ id: 'p2', at: t.at(t.now() - 60 * 1000) }]);
    expect(await t.watch.run()).toEqual({ member: 'ok' });
    expect(t.sendPush).toHaveBeenCalledTimes(2);
    expect(t.sendPush.mock.calls[1][0].title).toBe('✅ Phone location for Member is reporting again');
  });

  it('a user with no store account is skipped and never recorded', async () => {
    const t = setup();
    t.store.data.unconfigured.add('member');
    expect(await t.watch.run()).toEqual({ member: 'skipped' });
    expect(t.witness.lastMovedAt).not.toHaveBeenCalled();
    expect(await t.monitor.report()).toEqual({});
  });

  it('a store outage is skipped; a refused credential counts toward the failure push', async () => {
    const t = setup();
    t.store.data.outage = { kind: 'unavailable', retryAfterSeconds: 60 };
    expect(await t.watch.run()).toEqual({ member: 'skipped' });
    t.store.data.outage = { kind: 'unavailable', reason: 'auth' };
    for (let i = 0; i < 3; i += 1) expect(await t.watch.run()).toEqual({ member: 'failed' });
    expect(t.sendPush).toHaveBeenCalledTimes(1);
    expect(t.sendPush.mock.calls[0][0].title).toBe('⚠️ Phone location for Member stopped syncing');
    expect(t.sendPush.mock.calls[0][0].message).toMatch(/sign-in expired/);
  });

  it('after cutover (no witness, heartbeats on) 3 h without a point is a gap', async () => {
    const t = setup({ witnessReading: { kind: 'none' }, heartbeat: true });
    t.store.data.add('member', [{ id: 'p1', at: t.at(START - 4 * HOUR) }]);
    expect(await t.watch.run()).toEqual({ member: 'gap' });
  });

  it('one user failing does not stop the others', async () => {
    const t = setup();
    const watch = new LocationSourceWatch({
      timeline: { lastPointAt: vi.fn().mockRejectedValueOnce(new Error('boom')).mockResolvedValue({ kind: 'unconfigured' }) },
      witness: t.witness, sink: { report: vi.fn() }, clock: new SystemClock({ now: () => START }),
      listUsers: () => ['a', 'b'], logger: { warn: vi.fn(), info: vi.fn() },
    });
    expect(await watch.run()).toEqual({ a: 'error', b: 'skipped' });
  });
});
