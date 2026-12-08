import { describe, it, expect } from 'vitest';
import { LivenessTargetStateReader } from './LivenessTargetStateReader.mjs';

const liveness = (entries) => ({
  getLastSnapshot: (id) => (entries[id] ? { snapshot: { state: entries[id].state }, online: entries[id].online } : null),
  isOnline: (id) => !!entries[id]?.online,
});

describe('LivenessTargetStateReader', () => {
  const reader = new LivenessTargetStateReader({ liveness: liveness({
    tv: { state: 'playing', online: true },
    den: { state: 'buffering', online: true },
    office: { state: 'paused', online: true },
    garage: { state: 'playing', online: false },
  }) });

  it('maps the cached snapshot to playing, idle or off', () => {
    expect(reader.stateOf('tv')).toBe('playing');
    expect(reader.stateOf('den')).toBe('playing');
    expect(reader.stateOf('office')).toBe('idle');
    expect(reader.stateOf('garage')).toBe('off');
  });

  it('knows nothing of a device that never reported', () => {
    expect(reader.stateOf('attic')).toBeNull();
  });

  it('refuses a missing liveness service', () => {
    expect(() => new LivenessTargetStateReader({})).toThrow(TypeError);
  });
});
