import { nextRandom, shuffle } from '../../../../../../__capabilities/gaming/portable/mechanics/random.mjs';
import { diatonicStaffShape } from './buildScheme.js';
import { chordPitchClasses, chordSymbol, rootPitchClass, slashSymbol } from './chordMaterial.js';
import { CHORD_TIERS, STAFF_TIERS } from './dimensions.js';
import { dealLadderPrompts } from './readingLadder.js';

/**
 * Reading prompts for a game whose actions are played, not addressed: one
 * prompt per slot, none answerable by playing another.
 */

const ONE_CLEF = Object.freeze({ 'treble-only': 'treble', 'bass-only': 'bass' });

function staffCandidates({ tier, texture, clefs }, hand) {
  const clef = ONE_CLEF[clefs] ?? (hand === 'left' ? 'bass' : 'treble');
  const pool = STAFF_TIERS[tier][clef];
  return pool.map((_, index) => ({
    kind: 'staff',
    pitches: [diatonicStaffShape(index, pool, texture, clef === 'treble')].flat(),
    clef,
  }));
}

function chordCandidates({ tier }) {
  const { roots, qualities } = CHORD_TIERS[tier];
  return roots.flatMap((root) => qualities.map((quality) => ({
    kind: 'chord', root, quality, pitchClasses: chordPitchClasses(root, quality),
  })));
}

/** The bass note a chord must be played over, and the symbol that says so. */
function withBass(chord, inversions, rngState) {
  const rootPc = rootPitchClass(chord.root);
  let bass = null;
  let state = rngState;
  if (inversions === 'root') bass = rootPc;
  if (inversions === 'named') {
    const next = nextRandom(state);
    state = next.state;
    bass = chord.pitchClasses[Math.floor(next.value * chord.pitchClasses.length)];
  }
  const symbol = slashSymbol(chordSymbol(chord.root, chord.quality), bass, rootPc);
  return { prompt: { ...chord, bass, symbol }, rngState: state };
}

const tones = (prompt) => (prompt.kind === 'staff' ? prompt.pitches : prompt.pitchClasses);
const within = (a, b) => tones(a).every((tone) => tones(b).includes(tone));
const collides = (a, b) => within(a, b) || within(b, a);

/** The same thing to read; a chord over a different bass is still that chord. */
const repeats = (candidate, last) => Boolean(last) && last.kind === candidate.kind
  && (candidate.kind === 'staff'
    ? candidate.pitches.join() === last.pitches.join()
    : candidate.root === last.root && candidate.quality === last.quality);

/**
 * @param {object} level `readingLevelFor` output
 * @param {object} options
 * @param {Array<{ id: string, hand: 'left'|'right' }>} options.slots
 * @param {number} options.seed
 * @param {object|null} [options.previous] the last deal; no slot gets its prompt again
 * @returns {Object<string, object>} a staff or chord prompt per slot id
 */
export function dealPrompts(level, { slots, seed, previous = null }) {
  // A reading-ladder step (`readingLadder.js`) deals by its own dimensions.
  if (level?.ladder) return dealLadderPrompts(level, { slots, seed, previous });
  const chords = level.vocabulary === 'chords';
  const deal = {};
  const taken = [];
  let rngState = Number(seed) >>> 0;

  for (const { id, hand } of slots) {
    const shuffled = shuffle(chords ? chordCandidates(level) : staffCandidates(level, hand), rngState);
    rngState = shuffled.rngState;
    let prompt = shuffled.items.find((candidate) => (
      !repeats(candidate, previous?.[id]) && !taken.some((other) => collides(candidate, other))
    ));
    if (!prompt) throw new Error(`no reading prompt left for slot "${id}"`);
    if (chords) ({ prompt, rngState } = withBass(prompt, level.inversions, rngState));
    deal[id] = prompt;
    taken.push(prompt);
  }
  return deal;
}

export default dealPrompts;
