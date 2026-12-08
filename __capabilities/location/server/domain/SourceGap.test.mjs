import { describe, expect, it } from 'vitest';
import { evaluateSourceGap } from './SourceGap.mjs';

const HOUR = 60 * 60 * 1000;
const nowMs = Date.parse('2026-12-08T20:00:00.000Z');
const ago = (ms) => new Date(nowMs - ms).toISOString();

describe('evaluateSourceGap', () => {
  it('a gap when the witness moved well after the last point and 3 h have passed', () => {
    expect(evaluateSourceGap({ nowMs, lastAt: ago(4 * HOUR), witness: { kind: 'moved', movedAt: ago(2 * HOUR) } }))
      .toEqual({ gap: true, reason: 'witness_moved' });
  });

  it('no gap when the witness has not moved since the last point (still at home)', () => {
    expect(evaluateSourceGap({ nowMs, lastAt: ago(10 * HOUR), witness: { kind: 'moved', movedAt: ago(11 * HOUR) } }).gap).toBe(false);
  });

  it('no gap when the witness moved within 30 min of the last point', () => {
    expect(evaluateSourceGap({ nowMs, lastAt: ago(4 * HOUR), witness: { kind: 'moved', movedAt: ago(4 * HOUR - 20 * 60 * 1000) } }).gap).toBe(false);
  });

  it('no gap before 3 h even when the witness moved', () => {
    expect(evaluateSourceGap({ nowMs, lastAt: ago(2 * HOUR), witness: { kind: 'moved', movedAt: ago(HOUR) } }).gap).toBe(false);
  });

  it('a gap after 24 h of silence, with or without a witness', () => {
    for (const witness of [{ kind: 'moved', movedAt: null }, { kind: 'none' }, { kind: 'unknown' }]) {
      expect(evaluateSourceGap({ nowMs, lastAt: ago(25 * HOUR), witness })).toEqual({ gap: true, reason: 'silence' });
    }
    expect(evaluateSourceGap({ nowMs, lastAt: null, witness: { kind: 'none' } })).toEqual({ gap: true, reason: 'silence' });
  });

  it('without a witness, 3 h is a gap only for a source that sends heartbeats', () => {
    expect(evaluateSourceGap({ nowMs, lastAt: ago(4 * HOUR), witness: { kind: 'none' } }).gap).toBe(false);
    expect(evaluateSourceGap({ nowMs, lastAt: ago(4 * HOUR), witness: { kind: 'none' }, heartbeatExpected: true }))
      .toEqual({ gap: true, reason: 'heartbeat_missed' });
  });

  it('an unreadable witness falls back to the 24 h rule', () => {
    expect(evaluateSourceGap({ nowMs, lastAt: ago(10 * HOUR), witness: { kind: 'unknown' }, heartbeatExpected: true }).gap).toBe(false);
  });
});
