import { shuffle } from "../../../../../../__capabilities/gaming/portable/mechanics/random.mjs";
import { DEFAULT_BLACK_KEY_SPELLING } from '../../../../../../__capabilities/music-notation/browser/model/pitch.js';
import { materialFor } from './resolveAddressing.js';
import { validateChordScheme } from '../../PianoChessGame/chordAddress.js';
import { validateStaffScheme } from '../../PianoChessGame/staffAddress.js';

/**
 * Turn a resolved addressing config into the scheme the games already consume.
 *
 * The scheme shape is unchanged and deliberately so: `{ id, kind?, roots,
 * qualities }`, where `roots` addresses the X axis and `qualities` the Y axis
 * whatever the values happen to mean. Chess, Checkers and Connect Four all read
 * that shape today, and the point of this module is to give them ONE builder
 * instead of three hard-coded constants — not to change what they consume.
 *
 * Validation is the existing validators', not a new one. `validateChordScheme`
 * already knows the four rules that make a chord vocabulary legal (distinctness,
 * pitch-class collisions, the semitone runs that would swallow the help
 * gestures, and label ambiguity), and re-deriving them here would be a second
 * opinion that could disagree with the first.
 */
export function buildScheme(resolved, { size = 8, seed = 0 } = {}) {
  const vocabulary = resolved?.vocabulary ?? 'staff';
  const clefs = resolved?.clefs ?? 'grand';
  const x = axisValues(vocabulary, 'x', resolved?.x, size, seed, clefs, resolved?.texture);
  const y = axisValues(vocabulary, 'y', resolved?.y, size, (seed + 0x9E3779B9) >>> 0, clefs, resolved?.texture);

  // Two independent draws, so the axes do not move together across turns —
  // shuffling both with one seed re-deals the board while keeping every
  // (file, rank) pair's RELATIONSHIP intact, which is most of what a player
  // memorises.
  const scheme = vocabulary === 'chords'
    ? { id: schemeId(resolved, seed), roots: x, qualities: y, inversions: resolved?.inversions ?? 'any' }
    : { id: schemeId(resolved, seed), kind: 'staff', roots: x, qualities: y };

  const validation = vocabulary === 'chords'
    ? validateChordScheme(scheme)
    : validateStaffScheme(scheme);

  return { scheme, valid: validation.valid, errors: validation.errors ?? [] };
}

/**
 * The scheme a game should actually use, with the escape hatch and the fallback.
 *
 * An explicit `scheme` in config always wins — that is what it is for. A scheme
 * that fails validation is REFUSED, never silently repaired: the existing
 * `createChessGameState` already checks a custom scheme before accepting one,
 * and a board built from a half-applied scheme has squares no key can address.
 */
export function schemeFor(resolved, { size = 8, seed = 0, fallback = null } = {}) {
  if (resolved?.scheme) {
    const explicit = resolved.scheme;
    const validation = explicit.kind === 'staff'
      ? validateStaffScheme(explicit)
      : validateChordScheme(explicit);
    if (validation.valid) return { scheme: explicit, valid: true, errors: [], source: 'explicit' };
    return {
      scheme: fallback ?? buildScheme(resolved, { size, seed }).scheme,
      valid: false,
      errors: validation.errors ?? [],
      source: 'rejected-explicit',
    };
  }
  return { ...buildScheme(resolved, { size, seed }), source: 'built' };
}

/** How many notes each texture puts on a card. */
const TEXTURE_DEGREES = Object.freeze({ single: 1, dyad: 2, triad: 3 });

/** C D E F G A B. */
const NATURAL_PCS = Object.freeze([0, 2, 4, 5, 7, 9, 11]);
const pitchClass = (midi) => ((midi % 12) + 12) % 12;
/** The line or space a pitch is drawn on, in the staff's own spelling. */
const letterOf = (midi) => {
  const pc = pitchClass(midi);
  const natural = DEFAULT_BLACK_KEY_SPELLING[pc] === 'sharp' ? pc - 1
    : DEFAULT_BLACK_KEY_SPELLING[pc] === 'flat' ? pc + 1 : pc;
  return NATURAL_PCS.indexOf(natural);
};

/**
 * The shape a slot is read as: a triad is three notes stacked in thirds on the
 * page, a dyad is a fifth.
 *
 * Counted in NOTE LETTERS from the root, never in semitones and never in places
 * along the pool. Fixed semitones put sharps on a naturals axis and F♯ into F
 * major. Pool places assume the pool is exactly one scale per octave, and none
 * of the tiers is: the one-octave tiers list C twice (B stacked to B-C-E), the
 * five-finger tier stops at G (D-F-C), and the chromatic tier counts semitones
 * (C-D-E).
 *
 * The note on each letter comes from the tier: a tier that only has the altered
 * one (B♭ in F major) uses it; a tier that has both takes whichever makes the
 * fifth perfect or the third major or minor, the natural first; a letter the
 * tier leaves out is natural. So the interval still varies with the degree (B-F
 * is a diminished fifth), which is the thing being read.
 *
 * Treble stacks upward from the root. Bass stacks downward, so the slot's own
 * note is the top of the shape.
 *
 * @param {number} index slot on the axis
 * @param {number[]} pool the tier's pitch material for this axis, low to high
 * @param {'single'|'dyad'|'triad'} texture
 * @param {boolean} upper stack upward (treble) or downward (bass)
 */
export function diatonicStaffShape(index, pool, texture = 'single', upper = true) {
  const degrees = TEXTURE_DEGREES[texture] ?? 1;
  if (degrees === 1 || !pool.length) return pool[index];
  const root = pool[index];
  const direction = upper ? 1 : -1;
  const inTier = new Set(pool.map(pitchClass));
  const rootLetter = letterOf(root);
  // A dyad is the root and its fifth, not the root and its third: the fifth is
  // the interval a hand finds without looking.
  const steps = degrees === 3 ? [2, 4] : [4];
  const others = steps.map((step) => {
    const natural = NATURAL_PCS[(((rootLetter + direction * step) % 7) + 7) % 7];
    const altered = [natural - 1, natural + 1].map(pitchClass)
      .filter((pc) => inTier.has(pc) && letterOf(pc) === NATURAL_PCS.indexOf(natural));
    const choices = altered.length && !inTier.has(natural) ? altered : [natural, ...altered];
    const distance = (pc) => pitchClass(direction * (pc - root));
    const clean = step === 4 ? [7] : [3, 4];
    const chosen = choices.find((pc) => clean.includes(distance(pc))) ?? choices[0];
    return root + direction * distance(chosen);
  });
  return [root, ...others].sort((a, b) => a - b);
}

function axisValues(vocabulary, axis, config, size, seed, clefs, texture = 'single') {
  const pool = materialFor(vocabulary, axis, config?.tier ?? 2, clefs);
  // Take from the LOW end so a wider pool stays anchored where the narrower one
  // was: raising a tier should add material a player has not met, not move the
  // material they have.
  const other = vocabulary === 'staff' ? materialFor(vocabulary, axis === 'x' ? 'y' : 'x', config?.tier ?? 2, clefs) : [];
  const upper = vocabulary !== 'staff' || Math.min(...pool) > Math.min(...other);
  const taken = pool.slice(0, size).map((value, index) => (
    vocabulary === 'staff' ? diatonicStaffShape(index, pool, texture, upper) : value
  ));
  if (config?.order === 'shuffled') return shuffle(taken, seed).items;
  // Reverse is the same scale read downward — every interval still where it was,
  // so it is a real step up from sequential without throwing away the structure
  // a shuffle destroys.
  if (config?.order === 'reverse') return [...taken].reverse();
  return taken;
}

const orderMark = (order) => (order === 'shuffled' ? 's' : order === 'reverse' ? 'r' : '');

function schemeId(resolved, seed) {
  const parts = [
    resolved?.vocabulary ?? 'staff',
    resolved?.vocabulary === 'chords' ? null : (resolved?.clefs ?? 'grand'),
    resolved?.vocabulary === 'staff' && resolved?.texture !== 'single' ? resolved?.texture : null,
    `x${resolved?.x?.tier ?? 2}${orderMark(resolved?.x?.order)}`,
    `y${resolved?.y?.tier ?? 2}${orderMark(resolved?.y?.order)}`,
    resolved?.vocabulary === 'chords' && resolved?.inversions && resolved.inversions !== 'any'
      ? `inv-${resolved.inversions}` : null,
  ].filter(Boolean);
  const shuffled = resolved?.x?.order === 'shuffled' || resolved?.y?.order === 'shuffled';
  // The seed is part of the identity only when something actually moved —
  // otherwise every turn would look like a re-deal to anything keyed on the id.
  return shuffled ? `${parts.join('-')}:${seed >>> 0}` : parts.join('-');
}

export default buildScheme;
