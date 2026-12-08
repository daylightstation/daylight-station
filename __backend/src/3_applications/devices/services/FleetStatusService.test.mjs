import { describe, it, expect } from 'vitest';
import { FleetStatusService, createFirmwareLastSeen, firmwareRead, duration } from './FleetStatusService.mjs';

const clockAt = (ms) => ({ now: () => ms });

function fakeGateway() {
  let listener = null;
  return { subscribe: (_sources, l) => { listener = l; }, emit: (s) => listener(s) };
}

describe('FleetStatusService', () => {
  it('reports each member, and a broken read as unknown without hiding the rest', () => {
    const service = new FleetStatusService({
      clock: clockAt(Date.parse('2026-12-08T20:00:00Z')),
      members: [
        { id: 'server', name: 'Server', kind: 'server', read: () => ({ state: 'online', detail: 'Up 3 h' }) },
        { id: 'hub', name: 'Hub', kind: 'hub', read: () => { throw new Error('boom'); } },
      ],
    });
    const { members } = service.status();
    expect(members[0]).toMatchObject({ id: 'server', state: 'online', detail: 'Up 3 h', keepalive: true });
    expect(members[1]).toMatchObject({ id: 'hub', state: 'unknown', detail: 'Could not read: boom' });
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
    expect(firmwareRead({ lastSeen, sources: ['obd-relay'] })(now).state).toBe('quiet');
  });

  it('says durations in the unit that reads', () => {
    expect(duration(30_000)).toBe('1 min');
    expect(duration(5 * 3600_000)).toBe('5 h');
    expect(duration(3 * 86_400_000)).toBe('3 d');
  });
});
