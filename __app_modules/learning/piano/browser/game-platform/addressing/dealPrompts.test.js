import { describe, expect, it } from 'vitest';

import { addressingPolicyFor } from './addressingPolicy.js';
import { chordPitchClasses, chordSymbol, rootPitchClass, slashSymbol } from './chordMaterial.js';
import { dealPrompts } from './dealPrompts.js';
import { PATHS } from './managedAddressing.js';
import { readingLevelFor } from './readingLevel.js';

const SLOTS = Object.freeze([
  { id: 'left', hand: 'left' }, { id: 'down', hand: 'left' },
  { id: 'up', hand: 'right' }, { id: 'right', hand: 'right' },
]);
const SEEDS = Array.from({ length: 200 }, (_, seed) => seed);
const BLACK_KEYS = [1, 3, 6, 8, 10];
const RANGES = { treble: [60, 84], bass: [40, 64] };

const levelAt = (vocabulary, startStage, clefs = 'grand') => readingLevelFor(
  addressingPolicyFor({
    config: { enabled: true, defaults: { vocabulary, startStage, clefs } },
    learnerId: 'user_1',
    completedGames: 0,
  }),
  'tiles-2048',
);

const tones = (prompt) => (prompt.kind === 'staff' ? prompt.pitches : prompt.pitchClasses);
const identity = (prompt) => (prompt.kind === 'staff' ? prompt.pitches.join(',') : `${prompt.root} ${prompt.quality}`);
const isSubset = (a, b) => a.every((tone) => b.includes(tone));

/** Every seed, dealt cold and again over the deal before it. */
function deals(level) {
  let previous = null;
  return SEEDS.flatMap((seed) => {
    const cold = dealPrompts(level, { slots: SLOTS, seed });
    const chained = dealPrompts(level, { slots: SLOTS, seed, previous });
    const rows = [{ seed, deal: cold, previous: null }, { seed, deal: chained, previous }];
    // The hardest case: the same seed over its own result.
    rows.push({ seed, deal: dealPrompts(level, { slots: SLOTS, seed, previous: cold }), previous: cold });
    previous = chained;
    return rows;
  });
}

function expectSoundDeals(level) {
  for (const { seed, deal, previous } of deals(level)) {
    expect(Object.keys(deal), `seed ${seed}`).toEqual(SLOTS.map((slot) => slot.id));
    const prompts = Object.values(deal);
    prompts.forEach((a, i) => prompts.forEach((b, j) => {
      if (i !== j) expect(isSubset(tones(a), tones(b)), `seed ${seed}: ${identity(a)} in ${identity(b)}`).toBe(false);
    }));
    if (previous) {
      for (const { id } of SLOTS) expect(identity(deal[id]), `seed ${seed} ${id}`).not.toBe(identity(previous[id]));
    }
  }
}

const stages = (vocabulary) => PATHS[vocabulary].map((_, stage) => stage);

describe.each(['grand', 'treble-only', 'bass-only'])('staff prompts, %s', (clefs) => {
  describe.each(stages('staff'))('stage %i', (stage) => {
    const level = levelAt('staff', stage, clefs);

    it('is the level under test', () => {
      expect(level).toMatchObject({ vocabulary: 'staff', stage, clefs });
    });

    it('deals four distinct prompts and never repeats a slot', () => expectSoundDeals(level));

    it('puts each slot on its clef, inside the range the tile can draw', () => {
      for (const { deal } of deals(level)) {
        for (const { id, hand } of SLOTS) {
          const prompt = deal[id];
          const handClef = hand === 'left' ? 'bass' : 'treble';
          const clef = { grand: handClef, 'treble-only': 'treble', 'bass-only': 'bass' }[clefs];
          expect(prompt).toMatchObject({ kind: 'staff', clef });
          const [low, high] = RANGES[clef];
          expect(prompt.pitches.length).toBe({ single: 1, dyad: 2, triad: 3 }[level.texture]);
          expect(Math.min(...prompt.pitches)).toBeGreaterThanOrEqual(low);
          expect(Math.max(...prompt.pitches)).toBeLessThanOrEqual(high);
          expect(Math.max(...prompt.pitches) - Math.min(...prompt.pitches)).toBeLessThanOrEqual(12);
          if (level.tier === 2) {
            expect(prompt.pitches.filter((pitch) => BLACK_KEYS.includes(pitch % 12))).toEqual([]);
          }
        }
      }
    });
  });
});

describe.each(stages('chords'))('chord prompts, stage %i', (stage) => {
  const level = levelAt('chords', stage);

  it('deals four distinct prompts and never repeats a slot', () => expectSoundDeals(level));

  it('spells each chord and asks for the bass the level wants', () => {
    for (const { deal } of deals(level)) {
      for (const prompt of Object.values(deal)) {
        const rootPc = rootPitchClass(prompt.root);
        expect(prompt.kind).toBe('chord');
        expect(prompt.pitchClasses).toEqual(chordPitchClasses(prompt.root, prompt.quality));
        if (level.inversions === 'any') expect(prompt.bass).toBeNull();
        if (level.inversions === 'root') expect(prompt.bass).toBe(rootPc);
        if (level.inversions === 'named') expect(prompt.pitchClasses).toContain(prompt.bass);
        expect(prompt.symbol).toBe(slashSymbol(chordSymbol(prompt.root, prompt.quality), prompt.bass, rootPc));
      }
    }
  });
});

describe('dealing', () => {
  it('names inversions, not only root position', () => {
    const prompts = deals(levelAt('chords', 4)).flatMap(({ deal }) => Object.values(deal));
    expect(prompts.some((prompt) => prompt.bass !== rootPitchClass(prompt.root))).toBe(true);
  });

  it.each([['staff', 3], ['chords', 5]])('gives the same %s deal for the same seed and input', (vocabulary, stage) => {
    const level = levelAt(vocabulary, stage);
    const previous = dealPrompts(level, { slots: SLOTS, seed: 1 });
    const input = { slots: SLOTS, seed: 7, previous };
    expect(dealPrompts(level, input)).toEqual(dealPrompts(level, input));
  });
});
