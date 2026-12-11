import { describe, it, expect } from 'vitest';
import { splitFor, goalPercent, partBreakDue } from './lessonSplit.js';

const S17 = splitFor(17 * 60, 12);

describe('lessonSplit (kiosk)', () => {
  it('a short lesson keeps the ordinary threshold and never breaks', () => {
    const s = splitFor(8 * 60, 12);
    expect(goalPercent(s, 30, 90)).toBe(90);
    expect(partBreakDue(s, 50, { sittingStartPercent: 0 })).toBeNull();
  });

  it('a sitting from the start aims at part 1\'s mark; one starting in part 2, or after part 1 counted, at the lesson threshold', () => {
    expect(goalPercent(S17, 0, 90)).toBe(45);
    expect(goalPercent(S17, 50, 90)).toBe(90);
    expect(goalPercent(S17, 0, 90, [0])).toBe(90);
    const s32 = splitFor(32 * 60, 12);
    expect(goalPercent(s32, 40, 90)).toBeCloseTo(100 / 3 + (100 / 3) * 0.9);
  });

  it('the break comes once, at the end of a part this sitting watched into', () => {
    expect(partBreakDue(S17, 49, { sittingStartPercent: 0 })).toBeNull();
    expect(partBreakDue(S17, 50.2, { sittingStartPercent: 0 })).toEqual({ index: 0, part: 1, of: 2 });
    expect(partBreakDue(S17, 50.2, { sittingStartPercent: 0, shown: [0] })).toBeNull();
  });

  it('no break when resuming at the start of part 2, after a seek far past it, or for a part already counted', () => {
    expect(partBreakDue(S17, 50.5, { sittingStartPercent: 50 })).toBeNull();
    expect(partBreakDue(S17, 70, { sittingStartPercent: 0 })).toBeNull();
    expect(partBreakDue(S17, 50.5, { sittingStartPercent: 0, creditedIndexes: [0] })).toBeNull();
  });
});

// The server splits on whole seconds; a fraction over the limit must not differ.
describe('splitFor — whole seconds, as the server counts them', () => {
  it('does not split a lesson that rounds to the limit', () => {
    expect(splitFor(720.4, 12).count).toBe(1);
  });
});
