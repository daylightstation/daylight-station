import { describe, it, expect } from 'vitest';
import {
  stretchErrors, normalizeStretch, minimumSentences, resolveDaySize, stretchBonus, daySizeOptions,
} from "./daySize.mjs";

const stretch = { max: 10, coinsPerSentence: 1 };

describe('day size (enrollment stretch)', () => {
  it('derives the floor from lessonSize ÷ rungs', () => {
    expect(minimumSentences(12, 4)).toBe(3);
    expect(minimumSentences(20, 4)).toBe(5);
    expect(minimumSentences(1, 4)).toBe(1);
  });

  it('runs at the floor until the learner chooses, and clamps a choice to [min, max]', () => {
    expect(resolveDaySize({ minimum: 3, stretch, chosen: null })).toBe(3);
    expect(resolveDaySize({ minimum: 3, stretch, chosen: 5 })).toBe(5);
    expect(resolveDaySize({ minimum: 3, stretch, chosen: 50 })).toBe(10);
    expect(resolveDaySize({ minimum: 3, stretch, chosen: 1 })).toBe(3);
    expect(resolveDaySize({ minimum: 3, stretch: null, chosen: 5 })).toBe(3);
  });

  it('pays coinsPerSentence for each sentence above the floor', () => {
    expect(stretchBonus({ minimum: 3, stretch, sentences: 3 })).toBe(0);
    expect(stretchBonus({ minimum: 3, stretch, sentences: 5 })).toBe(2);
    expect(stretchBonus({ minimum: 3, stretch: { max: 10, coinsPerSentence: 2 }, sentences: 10 })).toBe(14);
    expect(stretchBonus({ minimum: 3, stretch: null, sentences: 10 })).toBe(0);
  });

  it('offers every size from the floor to max with its bonus', () => {
    const options = daySizeOptions({ minimum: 3, stretch });
    expect(options.map((o) => o.sentences)).toEqual([3, 4, 5, 6, 7, 8, 9, 10]);
    expect(options[0].bonusCoins).toBe(0);
    expect(options.at(-1).bonusCoins).toBe(7);
    expect(daySizeOptions({ minimum: 3, stretch: null })).toEqual([]);
  });

  it('validates the config', () => {
    expect(stretchErrors({ max: 10, coinsPerSentence: 1 }, { minimum: 3 })).toEqual([]);
    expect(stretchErrors({ max: 2 }, { minimum: 3 })[0]).toMatch(/below the minimum/);
    expect(stretchErrors({ max: 'ten' })).toContain('stretch.max must be an integer >= 1');
    expect(stretchErrors({ max: 10, coinsPerSentence: -1 })).toContain('stretch.coinsPerSentence must be an integer >= 0');
    expect(stretchErrors([])).toEqual(['stretch must be a mapping']);
    expect(normalizeStretch({ max: 10 })).toEqual({ max: 10, coinsPerSentence: 0 });
  });
});
