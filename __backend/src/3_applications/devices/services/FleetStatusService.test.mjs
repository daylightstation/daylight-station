import { describe, it, expect } from 'vitest';
import {
  FleetStatusService, createFirmwareLastSeen, firmwareRead, wakeRead, duration, intervalMs, searchFilter, logEvent,
} from './FleetStatusService.mjs';

const clockAt = (ms) => ({ now: () => ms });
// Reads in these tests settle at once; the deadline itself is the scheduler's.
const scheduler = { withDeadline: (work) => Promise.resolve(work) };

function fakeGateway() {
  let listener = null;
  return { subscribe: (_sources, l) => { listener = l; }, emit: (s) => listener(s) };
}

function fakeBus() {
  let message = null;
  let gone = null;
  return {
    onClientMessage: (cb) => { message = cb; },
    onClientDisconnection: (cb) => { gone = cb; },
    send: (clientId, frame) => message(clientId, frame),
    drop: (clientId) => gone(clientId),
  };
}

describe('FleetStatusService', () => {
  it('reports each member, and a broken read as unknown without hiding the rest', async () => {
    const service = new FleetStatusService({ scheduler,
      clock: clockAt(Date.parse('2026-12-08T20:00:00Z')),
      members: [
        { id: 'server', name: 'Server', kind: 'server', read: () => ({ state: 'online', detail: 'Up 3 h' }) },
        { id: 'hub', name: 'Hub', kind: 'hub', read: () => { throw new Error('boom'); } },
        { id: 'ha', name: 'Reader', kind: 'reader', read: async () => ({ state: 'online' }), opens: 'speakers' },
      ],
    });
    const { members } = await service.status();
    expect(members[0]).toMatchObject({ id: 'server', state: 'online', detail: 'Up 3 h', keepalive: true });
    expect(members[1]).toMatchObject({ id: 'hub', state: 'unknown', detail: 'Could not read: boom' });
    expect(members[2]).toMatchObject({ id: 'ha', state: 'online', opens: 'speakers' });
  });

  it('drills into a member: its info and its newest log events, narrowed by a search', async () => {
    const asked = [];
    const service = new FleetStatusService({ scheduler,
      clock: clockAt(0),
      queryLogs: async (q) => { asked.push(q); return [{ _time: '2026-12-08T20:00:00Z', level: 'warn', _msg: 'relay.gone', 'data.id': 'omr' }]; },
      members: [{ id: 'omr', name: 'OMR', kind: 'relay', read: () => ({ state: 'online' }),
        info: () => [{ label: 'Board', value: 'ESP32' }], logs: '"omr-relay"' }],
    });
    const d = await service.detail('omr', { search: 'gone "x', hours: 6 });
    expect(d.info).toEqual([{ label: 'Board', value: 'ESP32' }]);
    expect(asked[0]).toBe('_time:6h AND ("omr-relay") AND "gone" AND "x" | sort by (_time desc) | limit 40');
    expect(d.logs.events[0]).toMatchObject({ level: 'warn', event: 'relay.gone', text: 'id=omr' });
    expect(await service.detail('nobody')).toBeNull();
  });

  it('reports a member that does not answer in time as unknown', async () => {
    const late = { withDeadline: (_work, { errorFactory }) => Promise.reject(errorFactory()) };
    const service = new FleetStatusService({ scheduler: late, members: [{ id: 'a', name: 'A', kind: 'x', read: () => new Promise(() => {}) }] });
    expect((await service.status()).members[0]).toMatchObject({ state: 'unknown', detail: 'Could not read: no answer in time' });
    expect(() => new FleetStatusService({ members: [] })).toThrow('requires scheduler');
  });

  it('says why there are no logs rather than showing none', async () => {
    const service = new FleetStatusService({ scheduler, members: [{ id: 'a', name: 'A', kind: 'x', read: () => ({ state: 'online' }), logs: 'x' }] });
    expect((await service.detail('a')).logs).toMatchObject({ available: false, reason: 'The log store is not set up' });
  });
});

describe('firmware last seen', () => {
  it('is online within its window, offline past it, unknown before any frame', () => {
    let now = 1_000_000;
    const clock = { now: () => now };
    const gateway = fakeGateway();
    const lastSeen = createFirmwareLastSeen({ gateway, sources: ['kitchen-relay'], clock });
    const read = firmwareRead({ lastSeen, sources: ['kitchen-relay'], freshMs: 300_000 });
    expect(read(now).state).toBe('unknown');
    gateway.emit({ relayId: 'kitchen-relay', kind: 'hello', uptimeS: 7200 });
    expect(read(now)).toMatchObject({ state: 'online', detail: 'Board up 2 h' });
    now += 600_000;
    expect(read(now).state).toBe('offline');
  });

  it('a board with no keepalive rests as quiet, never offline', () => {
    let now = 0;
    const gateway = fakeGateway();
    const lastSeen = createFirmwareLastSeen({ gateway, sources: ['obd-relay'], clock: { now: () => now } });
    gateway.emit({ relayId: 'obd-relay', kind: 'heartbeat' });
    now = 9 * 86_400_000;
    expect(firmwareRead({ lastSeen, sources: ['obd-relay'], keepalive: false })(now).state).toBe('quiet');
  });

  it('a board holding its socket open is online however long since its last frame, offline once it drops', () => {
    let now = 0;
    const gateway = fakeGateway();
    const bus = fakeBus();
    const lastSeen = createFirmwareLastSeen({ gateway, clientLinks: bus, sources: ['omr-relay'], clock: { now: () => now } });
    const read = firmwareRead({ lastSeen, sources: ['omr-relay'] });
    bus.send('c1', { source: 'omr-relay', type: 'hello' });
    gateway.emit({ relayId: 'omr-relay', kind: 'hello' });
    now = 3_600_000;
    expect(read(now)).toMatchObject({ state: 'online', detail: 'Connected' });
    bus.drop('c1');
    now += 600_000;
    expect(read(now).state).toBe('offline');
  });

  it('a panel on a wake timer is online within two wakes and ten minutes', () => {
    const now = Date.parse('2026-12-08T21:00:00Z');
    expect(wakeRead({ lastAt: '2026-12-08T16:43:00Z', intervalMs: 6 * 3_600_000, now }).state).toBe('online');
    expect(wakeRead({ lastAt: '2026-08-24T04:55:00Z', intervalMs: 15 * 60_000, now }).state).toBe('offline');
    expect(wakeRead({ lastAt: null, intervalMs: 1, now }).state).toBe('unknown');
  });

  it('reads intervals and says durations in the unit that reads', () => {
    expect(intervalMs('6h')).toBe(6 * 3_600_000);
    expect(intervalMs('15min')).toBe(15 * 60_000);
    expect(intervalMs('nonsense')).toBe(0);
    expect(duration(30_000)).toBe('1 min');
    expect(duration(5 * 3600_000)).toBe('5 h');
    expect(duration(3 * 86_400_000)).toBe('3 d');
  });

  it('a search can only narrow: quotes and backslashes are dropped', () => {
    expect(searchFilter('error  "wifi\\')).toBe('"error" AND "wifi"');
    expect(searchFilter('')).toBe('');
    expect(logEvent({ _msg: 'x', 'data.a': '1', 'data.b': 'null' }).text).toBe('a=1');
  });
});
