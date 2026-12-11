import { describe, expect, it } from 'vitest';
import { goldOpensWords, replayLadderWord } from './goldHold.js';

describe('the held Gold day, in words', () => {
  it('says tomorrow when Gold opens the next household day, or when the day is not known', () => {
    expect(goldOpensWords('2026-12-11', '2026-12-10')).toBe('Gold tomorrow');
    expect(goldOpensWords('2026-12-11', null)).toBe('Gold tomorrow');
  });
  it('tells the truth when Gold opens on another day', () => {
    expect(goldOpensWords('2026-12-10', '2026-12-10')).toBe('Gold today');
    expect(goldOpensWords('2026-12-12', '2026-12-10')).toBe('Gold on Saturday');
    expect(goldOpensWords('2026-12-24', '2026-12-10')).toBe('Gold on Dec 24');
  });
  it('a held repeat reads the level done and when Gold opens; a chosen replay reads the level again', () => {
    expect(replayLadderWord({ word: 'Bronze', held: true, opensOn: '2026-12-11', dayKey: '2026-12-10' })).toBe('Bronze done · Gold tomorrow');
    expect(replayLadderWord({ word: 'Silver', held: true, opensOn: '2026-12-11', dayKey: '2026-12-10' })).toBe('Silver done · Gold tomorrow');
    expect(replayLadderWord({ word: 'Bronze', held: false })).toBe('Bronze again');
    // Held but no opening day known: nothing to promise.
    expect(replayLadderWord({ word: 'Silver', held: true, opensOn: null })).toBe('Silver done');
  });
});
