import { describe, expect, it } from 'vitest';

import { addressingPolicyFor } from './addressingPolicy.js';
import { dealPrompts } from './dealPrompts.js';
import { matchPrompt } from '../families/bound-action/promptMatcher.js';
import {
  DEFAULT_CLIMB_EVERY_MOVES, DEFAULT_READING_LADDER, climbLadder, ladderLevel, readingLadderFor,
} from './readingLadder.js';

const GAME = 'tiles-2048';
const SLOTS = Object.freeze([
  { id: 'left', hand: 'left' }, { id: 'down', hand: 'left' },
  { id: 'up', hand: 'right' }, { id: 'right', hand: 'right' },
]);
const BLACK = new Set([1, 3, 6, 8, 10]);
const isBlack = (note) => BLACK.has(((note % 12) + 12) % 12);
const ladderOf = (config, learnerId = 'kid_a') => readingLadderFor(addressingPolicyFor({ config, learnerId }), GAME);
const stepIds = (ladder) => ladder.steps.map((step) => step.id);

describe('readingLadderFor: where a child starts and how far they may go', () => {
  it('the default ladder: A, B, then 1 to 10, climbing every 20 moves', () => {
    expect(DEFAULT_READING_LADDER.map((step) => step.id)).toEqual(['A', 'B', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10']);
    expect(DEFAULT_CLIMB_EVERY_MOVES).toBe(20);
  });

  it('with no config at all, every child starts at step 1 (the reading 2048 has always dealt) with no cap', () => {
    const ladder = ladderOf(null);
    expect(ladder.steps[ladder.start].id).toBe('1');
    expect(ladder.cap).toBe(ladder.steps.length - 1);
    expect(ladder.climbEveryMoves).toBe(20);
  });

  it('a child\'s own start and cap, by step id', () => {
    const config = {
      enabled: true,
      readingLadder: { climbEveryMoves: 12 },
      users: {
        kid_b: { readingLadder: { start: 'B' } },
        kid_1: { readingLadder: { start: 1 } },
        kid_a: { readingLadder: { start: 'A', cap: 'A' } },
      },
    };
    const b = ladderOf(config, 'kid_b');
    expect([b.steps[b.start].id, b.steps[b.cap].id, b.climbEveryMoves]).toEqual(['B', '10', 12]);
    const one = ladderOf(config, 'kid_1');
    expect(one.steps[one.start].id).toBe('1');
    const young = ladderOf(config, 'kid_a');
    expect([young.steps[young.start].id, young.steps[young.cap].id]).toEqual(['A', 'A']);
  });

  it('the household start applies to a guest and to a child with no ladder of their own', () => {
    const config = { enabled: true, readingLadder: { start: 'B' }, users: { kid_x: {} } };
    expect(ladderOf(config, null).steps[ladderOf(config, null).start].id).toBe('B');
    expect(ladderOf(config, 'kid_x').steps[ladderOf(config, 'kid_x').start].id).toBe('B');
  });

  it('existing board-game keys carry over when no ladder start is stated', () => {
    const config = {
      enabled: true,
      users: {
        staged: { startStage: 2 },
        capped: { maxTexture: 'single' },
        dyads: { startStage: 4, maxTexture: 'dyad' },
        treble: { clefs: 'treble-only' },
      },
    };
    const at = (id) => { const l = ladderOf(config, id); return [l.steps[l.start].id, l.steps[l.cap].id]; };
    expect(at('staged')).toEqual(['3', '10']);
    expect(at('capped')).toEqual(['1', '2']);
    expect(at('dyads')).toEqual(['4', '4']); // start held under its own cap
    expect(at('treble')).toEqual(['B', '10']);
  });

  it('a start above the cap starts at the cap; an unknown step id is ignored, not guessed', () => {
    const config = { enabled: true, users: { kid_a: { readingLadder: { start: '5', cap: '2' } }, kid_b: { readingLadder: { start: 'Z', cap: 'Q' } } } };
    const a = ladderOf(config, 'kid_a');
    expect(a.steps[a.start].id).toBe('2');
    const b = ladderOf(config, 'kid_b');
    expect([b.steps[b.start].id, b.steps[b.cap].id]).toEqual(['1', '10']);
  });

  it('a household may replace the list; per-child config is only read when the block is enabled', () => {
    const steps = [
      { id: 'easy', staves: 'treble', notes: 1 },
      { id: 'hard', staves: 'split', notes: 2, accidentals: true },
    ];
    const ladder = ladderOf({ enabled: true, readingLadder: { steps, start: 'easy' } });
    expect(stepIds(ladder)).toEqual(['easy', 'hard']);
    const off = ladderOf({ enabled: false, users: { kid_a: { readingLadder: { start: 'A' } } } });
    expect(off.steps[off.start].id).toBe('1');
  });

  it('the chord track is a different thing: a child on chords gets no staff ladder', () => {
    expect(readingLadderFor(addressingPolicyFor({ config: { enabled: true, defaults: { vocabulary: 'chords' } }, learnerId: 'kid_a' }), GAME)).toBeNull();
  });
});

describe('climbLadder: one step every N moves, never past the cap', () => {
  const ladder = { steps: DEFAULT_READING_LADDER, start: 1, cap: 3, climbEveryMoves: 3 };

  it('climbs one step after N moves at a step and starts counting again', () => {
    let state = { index: 1, stepMoves: 0 };
    const seen = [];
    for (let move = 0; move < 12; move += 1) {
      state = climbLadder(state, ladder);
      seen.push(`${state.index}:${state.climbed ? 'up' : ''}`);
    }
    expect(seen).toEqual(['1:', '1:', '2:up', '2:', '2:', '3:up', '3:', '3:', '3:', '3:', '3:', '3:']);
  });
});

describe('dealing at every step: distinct, playable, matchable', () => {
  const SEEDS = Array.from({ length: 120 }, (_, seed) => seed);
  const levels = DEFAULT_READING_LADDER.map((step, index) => ladderLevel(DEFAULT_READING_LADDER, index));

  for (const level of levels) {
    it(`step ${level.stepId}: four cards, no shared key, reachable, each one answered by its own keys only`, () => {
      let previous = null;
      let accidentalDeals = 0;
      for (const seed of SEEDS) {
        const deal = dealPrompts(level, { slots: SLOTS, seed, previous });
        const pitchSets = SLOTS.map(({ id }) => deal[id].pitches);
        const all = pitchSets.flat();
        expect(new Set(all).size).toBe(all.length); // no key on two cards
        for (const { id, hand } of SLOTS) {
          const prompt = deal[id];
          const parts = prompt.staves ?? [{ clef: prompt.clef, pitches: prompt.pitches }];
          for (const part of parts) {
            expect(Math.max(...part.pitches) - Math.min(...part.pitches)).toBeLessThanOrEqual(12); // one hand
            for (const note of part.pitches) expect(part.clef === 'treble' ? note >= 60 : note < 60).toBe(true);
          }
          if (level.staves === 'treble') expect(prompt.clef).toBe('treble');
          if (level.staves === 'split') expect(prompt.clef).toBe(hand === 'left' ? 'bass' : 'treble');
          if (level.staves === 'both') {
            expect(parts.map((part) => part.clef)).toEqual(['treble', 'bass']);
            expect(level.notes.map(([t, b]) => `${t}+${b}`)).toContain(`${parts[0].pitches.length}+${parts[1].pitches.length}`);
          } else {
            expect(prompt.pitches).toHaveLength(level.notes);
          }
          if (!level.accidentals) expect(prompt.pitches.some(isBlack)).toBe(false);
          expect(matchPrompt(prompt.pitches, deal)).toBe(id);
          if (previous) expect(prompt.pitches.join()).not.toBe(previous[id].pitches.join());
        }
        if (all.some(isBlack)) accidentalDeals += 1;
        previous = deal;
      }
      if (level.accidentals) expect(accidentalDeals).toBe(SEEDS.length);
    });
  }

  it('a two-staff card is not answered by one hand alone', () => {
    const level = ladderLevel(DEFAULT_READING_LADDER, DEFAULT_READING_LADDER.findIndex((s) => s.id === '7'));
    const deal = dealPrompts(level, { slots: SLOTS, seed: 7 });
    const [treble, bass] = deal.left.staves;
    expect(matchPrompt(treble.pitches, deal)).toBeNull();
    expect(matchPrompt(bass.pitches, deal)).toBeNull();
    expect(matchPrompt([...bass.pitches, ...treble.pitches], deal)).toBe('left');
  });

  it('step A marks its keys; no other step does', () => {
    expect(levels.filter((level) => level.keyHints).map((level) => level.stepId)).toEqual(['A']);
  });
});
