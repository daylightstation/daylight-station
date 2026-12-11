import { nextRandom, shuffle } from '../../../../../../__capabilities/gaming/portable/mechanics/random.mjs';
import { readingSettings } from './readingSettings.js';

/**
 * THE READING LADDER — what an action game (2048 now; Tetris, the side
 * scroller and flashcards can take it later) asks a child to read, as an
 * ordered list of steps the household can edit.
 *
 * Board games do not use this. They keep `managedAddressingAt` and its
 * day-of-games climb; this ladder climbs WITHIN a game, one step every N moves,
 * and every game starts again at the child's start step.
 *
 * Each step states its dimensions independently:
 *
 *   staves       'treble'  every card on the treble staff
 *                'split'   left/down cards on the bass staff (left hand),
 *                          up/right cards on the treble staff (right hand)
 *                'both'    every card has a treble AND a bass part, played together
 *   notes        notes per card (1–3); for 'both', the allowed [treble, bass]
 *                pairs, e.g. [[2, 1], [1, 2]]
 *   accidentals  false: white keys only; true: sharps and flats in every deal
 *   range        { treble: [low, high], bass: [low, high] } MIDI; defaults by notes
 *   shape        'stacked' (thirds, the default) or 'open' (root, fifth, octave)
 *   keyHints     the on-screen keyboard marks each card's keys with its arrow
 *
 * Chord names are a separate track (`readingLevelFor`, vocabulary `chords`) and
 * are untouched: a child on chords gets no ladder.
 */

export const DEFAULT_CLIMB_EVERY_MOVES = 20;

export const DEFAULT_READING_LADDER = Object.freeze([
  { id: 'A', label: 'Keys shown', staves: 'treble', notes: 1, accidentals: false, keyHints: true },
  { id: 'B', label: 'Treble', staves: 'treble', notes: 1, accidentals: false },
  { id: '1', label: 'Both hands', staves: 'split', notes: 1, accidentals: false },
  { id: '2', label: 'Sharps & flats', staves: 'split', notes: 1, accidentals: true },
  { id: '3', label: 'Two notes', staves: 'split', notes: 2, accidentals: false },
  { id: '4', label: 'Two + sharps', staves: 'split', notes: 2, accidentals: true },
  { id: '5', label: 'Three notes', staves: 'split', notes: 3, accidentals: false },
  { id: '6', label: 'Three + sharps', staves: 'split', notes: 3, accidentals: true },
  { id: '7', label: 'Both staves', staves: 'both', notes: [[1, 1]], accidentals: false },
  { id: '8', label: 'Three, both staves', staves: 'both', notes: [[2, 1], [1, 2]], accidentals: false },
  { id: '9', label: 'Four, both staves', staves: 'both', notes: [[3, 1], [1, 3]], accidentals: false },
  { id: '10', label: 'Six + sharps', staves: 'both', notes: [[3, 3]], accidentals: true },
].map((step) => Object.freeze(step)));

const STAVES = new Set(['treble', 'split', 'both']);
const SHAPES = new Set(['stacked', 'open']);
const BLACK = new Set([1, 3, 6, 8, 10]);
const pitchClass = (note) => ((note % 12) + 12) % 12;
const isBlack = (note) => BLACK.has(pitchClass(note));
const isObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

/** Room on each staff for the most notes a card puts there: wider as cards fill. */
const DEFAULT_RANGES = Object.freeze({
  1: Object.freeze({ treble: [60, 72], bass: [48, 59] }),
  2: Object.freeze({ treble: [60, 79], bass: [40, 59] }),
  3: Object.freeze({ treble: [60, 81], bass: [38, 59] }),
});

const noteCount = (value) => {
  const n = Number(value);
  return Number.isInteger(n) && n >= 1 && n <= 3 ? n : null;
};

/** `[2, 1]` or `'2+1'`, as [treble, bass]. */
function pairOf(value) {
  const parts = typeof value === 'string' ? value.split('+') : value;
  if (!Array.isArray(parts) || parts.length !== 2) return null;
  const [treble, bass] = parts.map(noteCount);
  return treble && bass ? [treble, bass] : null;
}

function rangeOf(value, fallback) {
  if (!Array.isArray(value) || value.length !== 2) return fallback;
  const [low, high] = value.map(Number);
  return Number.isInteger(low) && Number.isInteger(high) && low < high ? [low, high] : fallback;
}

/** One configured step, checked; null when it cannot be dealt from. */
export function normalizeStep(raw) {
  if (!isObject(raw) || raw.id === undefined || raw.id === null || raw.id === '') return null;
  const staves = STAVES.has(raw.staves) ? raw.staves : null;
  if (!staves) return null;
  let notes;
  if (staves === 'both') {
    const list = (Array.isArray(raw.notes) && raw.notes.some((item) => Array.isArray(item) || typeof item === 'string')
      ? raw.notes : [raw.notes ?? [1, 1]]).map(pairOf).filter(Boolean);
    if (!list.length) return null;
    notes = list;
  } else {
    notes = noteCount(raw.notes ?? 1);
    if (!notes) return null;
  }
  const most = staves === 'both' ? Math.max(...notes.flat()) : notes;
  const ranges = DEFAULT_RANGES[most];
  return Object.freeze({
    id: String(raw.id),
    label: typeof raw.label === 'string' && raw.label.trim() ? raw.label.trim() : `Step ${raw.id}`,
    staves,
    notes,
    accidentals: raw.accidentals === true,
    shape: SHAPES.has(raw.shape) ? raw.shape : 'stacked',
    range: Object.freeze({
      treble: rangeOf(raw.range?.treble, ranges.treble),
      bass: rangeOf(raw.range?.bass, ranges.bass),
    }),
    keyHints: raw.keyHints === true,
  });
}

const DEFAULT_STEPS = Object.freeze(DEFAULT_READING_LADDER.map(normalizeStep));

function stepsFrom(value) {
  if (!Array.isArray(value)) return null;
  const steps = value.map(normalizeStep).filter(Boolean);
  const ids = new Set(steps.map((step) => step.id));
  return steps.length && ids.size === steps.length ? steps : null;
}

const indexOf = (steps, id) => (id === undefined || id === null ? -1 : steps.findIndex((step) => step.id === String(id)));
const TEXTURE_CAP = Object.freeze({ single: '2', dyad: '4', triad: '6' });

/**
 * This child's ladder for this game.
 *
 * Layers, later wins, each key on its own: `readingLadder` →
 * `games[gameId].readingLadder` → `users[id].readingLadder` →
 * `users[id].games[gameId].readingLadder`. The list itself (`steps`) is the
 * household's. With no ladder `start`, the board-game keys carry over:
 * `clefs: treble-only` starts at B, `startStage: n` at step n+1, and
 * `maxTexture` caps at 2 (single), 4 (dyad) or 6 (triad).
 *
 * @returns {{ steps: object[], start: number, cap: number, climbEveryMoves: number } | null}
 *   null for a child on the chord track
 */
export function readingLadderFor(policy, gameId) {
  const raw = policy?.config ?? null;
  const learnerId = policy?.learnerId ?? null;
  const { settings, managed } = readingSettings(raw, learnerId, gameId);
  if (settings.vocabulary === 'chords') return null;

  const enabled = raw?.enabled === true;
  const learner = managed ? raw.users[learnerId] : null;
  const household = enabled ? [raw.readingLadder, raw.games?.[gameId]?.readingLadder].filter(isObject) : [];
  const own = learner ? [learner.readingLadder, learner.games?.[gameId]?.readingLadder].filter(isObject) : [];

  let steps = DEFAULT_STEPS;
  for (const layer of household) steps = stepsFrom(layer.steps) ?? steps;

  let start = -1;
  let cap = -1;
  let climbEveryMoves = DEFAULT_CLIMB_EVERY_MOVES;
  for (const layer of [...household, ...own]) {
    const s = indexOf(steps, layer.start);
    if (s >= 0) start = s;
    if (layer.cap === null) cap = steps.length - 1;
    const c = indexOf(steps, layer.cap);
    if (c >= 0) cap = c;
    const every = Number(layer.climbEveryMoves);
    if (Number.isInteger(every) && every > 0) climbEveryMoves = every;
  }
  if (start < 0) {
    const carried = settings.clefs === 'treble-only' ? 'B' : String(1 + Math.min(5, settings.startStage));
    start = Math.max(0, indexOf(steps, carried));
  }
  if (cap < 0) cap = Math.max(-1, indexOf(steps, TEXTURE_CAP[settings.maxTexture]));
  if (cap < 0) cap = steps.length - 1;
  return { steps, start: Math.min(start, cap), cap, climbEveryMoves };
}

/**
 * One move at the current step. After `climbEveryMoves` moves there the next
 * step begins (one at a time, never past the cap) and the count starts again.
 */
export function climbLadder({ index, stepMoves = 0 }, { cap, climbEveryMoves = DEFAULT_CLIMB_EVERY_MOVES }) {
  const moves = stepMoves + 1;
  if (moves >= climbEveryMoves && index < cap) return { index: index + 1, stepMoves: 0, climbed: true };
  return { index, stepMoves: moves, climbed: false };
}

/** The level object a step deals from; self-contained, so a saved game keeps it. */
export function ladderLevel(steps, index) {
  const step = steps[index]?.range ? steps[index] : normalizeStep(steps[index]);
  return {
    ladder: true,
    vocabulary: 'staff',
    stepId: step.id,
    stage: index,
    label: step.label,
    staves: step.staves,
    notes: step.notes,
    accidentals: step.accidentals,
    shape: step.shape,
    range: { treble: [...step.range.treble], bass: [...step.range.bass] },
    keyHints: step.keyHints,
    clefs: step.staves === 'treble' ? 'treble-only' : 'grand',
  };
}

// ─── Dealing ─────────────────────────────────────────────────────────────

const WHITE_STEPS = Object.freeze([0, 2, 4, 5, 7, 9, 11]);
const naturalsIn = ([low, high]) => {
  const out = [];
  for (let note = low; note <= high; note += 1) if (WHITE_STEPS.includes(pitchClass(note))) out.push(note);
  return out;
};

const SHAPE_DEGREES = Object.freeze({
  stacked: Object.freeze({ 1: [0], 2: [0, 2], 3: [0, 2, 4] }),
  open: Object.freeze({ 1: [0], 2: [0, 4], 3: [0, 4, 7] }),
});

/** Every shape of `count` notes on one staff, white keys, then with one note altered to a black key. */
function staffShapes(range, count, shape, accidentals) {
  const whites = naturalsIn(range);
  const degrees = SHAPE_DEGREES[shape][count];
  const plain = [];
  for (let i = 0; i + degrees.at(-1) < whites.length; i += 1) plain.push(degrees.map((d) => whites[i + d]));
  if (!accidentals) return plain.map((pitches) => ({ pitches, altered: false }));
  const altered = [];
  for (const pitches of plain) {
    pitches.forEach((note, position) => {
      for (const delta of [-1, 1]) {
        const moved = note + delta;
        if (!isBlack(moved) || moved < range[0] || moved > range[1]) continue;
        const next = pitches.map((p, i) => (i === position ? moved : p)).sort((a, b) => a - b);
        if (new Set(next).size === next.length) altered.push(next);
      }
    });
  }
  return [
    ...plain.map((pitches) => ({ pitches, altered: false })),
    ...altered.map((pitches) => ({ pitches, altered: true })),
  ];
}

/** The cards a slot may be dealt at this level, before any are taken. */
function candidatesFor(level, hand) {
  const { staves, notes, accidentals, shape, range } = level;
  if (staves !== 'both') {
    const clef = staves === 'treble' || hand !== 'left' ? 'treble' : 'bass';
    return staffShapes(range[clef], notes, shape, accidentals).map(({ pitches, altered }) => ({
      prompt: { kind: 'staff', pitches, clef }, altered,
    }));
  }
  return notes.flatMap(([trebleCount, bassCount]) => {
    const trebles = staffShapes(range.treble, trebleCount, shape, accidentals);
    const basses = staffShapes(range.bass, bassCount, shape, accidentals);
    return trebles.flatMap((t) => basses.map((b) => ({
      prompt: {
        kind: 'staff',
        clef: 'grand',
        pitches: [...b.pitches, ...t.pitches],
        staves: [{ clef: 'treble', pitches: t.pitches }, { clef: 'bass', pitches: b.pitches }],
      },
      altered: t.altered || b.altered,
    })));
  });
}

/** Cards that share a staff; with sharps and flats, the first of each group has one. */
const groupOf = (level, hand) => (level.staves === 'split' ? hand : 'all');
const MAX_TRIED = 160;

/**
 * Four (or however many slots) cards at a ladder step: no key on two cards, no
 * card the same as that slot's last one, and — at a sharps-and-flats step — a
 * black key in every deal. Searched, not greedy, so a full step (six notes a
 * card) still finds its deal.
 */
export function dealLadderPrompts(level, { slots, seed, previous = null }) {
  let rngState = Number(seed) >>> 0;
  const seenGroups = new Set();
  const plans = slots.map(({ id, hand }) => {
    const group = groupOf(level, hand);
    const mustAlter = level.accidentals && !seenGroups.has(group);
    seenGroups.add(group);
    const shuffled = shuffle(candidatesFor(level, hand), rngState);
    rngState = nextRandom(shuffled.rngState).state;
    const last = previous?.[id]?.pitches?.join() ?? null;
    const usable = shuffled.items.filter((c) => (!mustAlter || c.altered) && c.prompt.pitches.join() !== last);
    return { id, candidates: usable.slice(0, MAX_TRIED) };
  });

  const taken = new Set();
  const chosen = [];
  const search = (i) => {
    if (i === plans.length) return true;
    for (const candidate of plans[i].candidates) {
      if (candidate.prompt.pitches.some((note) => taken.has(note))) continue;
      candidate.prompt.pitches.forEach((note) => taken.add(note));
      chosen.push(candidate.prompt);
      if (search(i + 1)) return true;
      chosen.pop();
      candidate.prompt.pitches.forEach((note) => taken.delete(note));
    }
    return false;
  };
  if (!search(0)) throw new Error(`no reading prompts left at step "${level.stepId}"`);
  return Object.fromEntries(plans.map((plan, i) => [plan.id, chosen[i]]));
}
