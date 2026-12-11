import { describe, it, expect } from 'vitest';
import { pickMoveParams, isMoveId } from './move.mjs';

describe('pickMoveParams', () => {
  // The phone as the source of a move sends its own fleet id, prefixed or bare, and its name.
  it('accepts the phone as the source: a fleet id, a bare id, and its name', () => {
    expect(pickMoveParams({ moveId: 'mv-1', moveFrom: 'fleet:phone', moveFromName: "KC's phone" }))
      .toEqual({ moveId: 'mv-1', moveFrom: 'fleet:phone', moveFromName: "KC's phone" });
    expect(pickMoveParams({ moveId: 'mv-1', moveFrom: 'phone' })).toEqual({ moveId: 'mv-1', moveFrom: 'phone' });
    expect(pickMoveParams({ moveId: 'mv-1', moveFrom: 'browser:3f2a9c', moveTo: 'fleet:tablet', moveToName: 'Tablet' }))
      .toEqual({ moveId: 'mv-1', moveFrom: 'browser:3f2a9c', moveTo: 'fleet:tablet', moveToName: 'Tablet' });
  });

  it('trims a value and drops only a bad one', () => {
    expect(pickMoveParams({ moveId: 'mv-1', moveFrom: '  fleet:phone ', moveFromName: 'x'.repeat(81) }))
      .toEqual({ moveId: 'mv-1', moveFrom: 'fleet:phone' });
    expect(pickMoveParams({ moveId: 'mv-1', moveFrom: 42, moveFromName: '   ' })).toEqual({ moveId: 'mv-1' });
  });

  it('a bad move id drops the whole move', () => {
    expect(pickMoveParams({ moveId: 'has space', moveFrom: 'fleet:phone' })).toEqual({});
    expect(pickMoveParams(null)).toEqual({});
    expect(isMoveId('a'.repeat(101))).toBe(false);
    expect(isMoveId('mv:2026-12-11_21.46')).toBe(true);
  });
});
