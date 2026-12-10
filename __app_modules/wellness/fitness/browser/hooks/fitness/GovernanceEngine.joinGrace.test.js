/**
 * A rider who joins while the video is already running gets
 * `join_grace_seconds` before the base requirement applies to them.
 * 2026-12-09: a mid-video join warned at once and paused the video for 76s.
 */
import { describe, it, expect } from 'vitest';
import { GovernanceEngine } from './GovernanceEngine.js';

const zoneRankMap = { cool: 0, active: 1 };
const zoneInfoMap = { cool: { id: 'cool', name: 'Cool' }, active: { id: 'active', name: 'Active' } };

function build(extra = { join_grace_seconds: 90 }) {
  const clock = { t: 1000000 };
  const engine = new GovernanceEngine(
    { roster: [], zoneProfileStore: null, snapshot: { zoneConfig: Object.values(zoneInfoMap) } },
    { now: () => clock.t }
  );
  engine.configure(
    { governed_labels: ['exercise'], grace_period_seconds: 30, ...extra },
    [{ id: 'default', name: 'default', minParticipants: 1, baseRequirement: { active: 'all' }, challenges: [] }],
    {}
  );
  engine.setMedia({ id: 'm', labels: ['exercise'] });
  // zones: { riderId: zone|null }
  const tick = (zones, after = 1000) => {
    clock.t += after;
    const ids = Object.keys(zones);
    engine.evaluate({ activeParticipants: ids, userZoneMap: zones, zoneRankMap, zoneInfoMap, totalCount: ids.length });
  };
  return { engine, tick };
}

describe('GovernanceEngine — join grace', () => {
  it('does not warn for a rider joining a running video, until the grace ends', () => {
    const { engine, tick } = build();
    tick({ alice: 'active' });
    tick({ alice: 'active', bob: null });
    tick({ alice: 'active', bob: 'cool' }, 60000);
    expect(engine.phase).toBe('unlocked');
    tick({ alice: 'active', bob: 'cool' }, 31000);
    expect(engine.phase).toBe('warning');
    engine.destroy();
  });

  it('ends the grace as soon as the joiner reaches the zone', () => {
    const { engine, tick } = build();
    tick({ alice: 'active' });
    tick({ alice: 'active', bob: 'cool' });
    tick({ alice: 'active', bob: 'active' });
    tick({ alice: 'active', bob: 'cool' });
    expect(engine.phase).toBe('warning');
    engine.destroy();
  });

  it('gives the grace once: a strap that drops and returns is not a new joiner', () => {
    const { engine, tick } = build();
    tick({ alice: 'active' });
    tick({ alice: 'active', bob: 'cool' });
    tick({ alice: 'active' });
    tick({ alice: 'active', bob: 'cool' }, 120000);
    expect(engine.phase).toBe('warning');
    engine.destroy();
  });

  it('does not apply before the video has opened', () => {
    const { engine, tick } = build();
    tick({ alice: 'cool' });
    tick({ alice: 'active', bob: 'cool' });
    expect(engine.phase).toBe('pending');
    engine.destroy();
  });

  it('is not a way to play with nobody working: with only joiners left they are governed', () => {
    const { engine, tick } = build();
    tick({ alice: 'active' });
    tick({ alice: 'active', bob: 'cool' });
    tick({ bob: 'cool' });
    expect(engine.phase).toBe('warning');
    engine.destroy();
  });

  it('ends with the video it was given in', () => {
    const { engine, tick } = build();
    tick({ alice: 'active' });
    tick({ alice: 'active', bob: 'cool' });
    engine.setMedia({ id: 'next', labels: ['exercise'] });
    tick({ alice: 'active', bob: 'cool' });
    expect(engine.phase).not.toBe('unlocked');
    engine.destroy();
  });

  it('a new session forgets who it has seen', () => {
    const { engine, tick } = build();
    tick({ alice: 'active', bob: 'active' });
    engine.resetSessionAlarms();
    tick({ alice: 'active' });
    tick({ alice: 'active', bob: 'cool' });
    expect(engine.phase).toBe('unlocked');
    engine.destroy();
  });

  it('is off when join_grace_seconds is not configured', () => {
    const { engine, tick } = build({});
    tick({ alice: 'active' });
    tick({ alice: 'active', bob: 'cool' });
    expect(engine.phase).toBe('warning');
    engine.destroy();
  });
});
