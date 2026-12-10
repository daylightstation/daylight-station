/**
 * Chord vocabulary: qualities, roots, pitch classes and symbols. Pure; knows
 * nothing about boards or squares, so any piano game can ask for a chord.
 */

const PITCH_CLASSES = Object.freeze({
  C: 0, 'C#': 1, Db: 1, D: 2, 'D#': 3, Eb: 3, E: 4, F: 5,
  'F#': 6, Gb: 6, G: 7, 'G#': 8, Ab: 8, A: 9, 'A#': 10, Bb: 10, B: 11,
});

export const CHORD_QUALITIES = Object.freeze({
  major: { label: '', name: 'major', intervals: [0, 4, 7] },
  minor: { label: 'm', name: 'minor', intervals: [0, 3, 7] },
  sus2: { label: 'sus2', name: 'suspended 2nd', intervals: [0, 2, 7] },
  sus4: { label: 'sus4', name: 'suspended 4th', intervals: [0, 5, 7] },
  seventh: { label: '7', name: 'dominant 7th', intervals: [0, 4, 7, 10] },
  add6: { label: '6', name: 'added 6th', intervals: [0, 4, 7, 9] },
  diminished: { label: 'dim', name: 'diminished', intervals: [0, 3, 6] },
  augmented: { label: 'aug', name: 'augmented', intervals: [0, 4, 8] },
  major7: { label: 'maj7', name: 'major 7th', intervals: [0, 4, 7, 11] },
  minor7: { label: 'm7', name: 'minor 7th', intervals: [0, 3, 7, 10] },
  // The 2nd voiced above the octave, which is what a player actually plays and
  // what the chord is normally called. Its pitch classes reduce to {0,2,4,7} —
  // the same set the old "add2" spelling addressed, so the board's collision
  // arithmetic is unchanged by the name.
  add9: { label: 'add9', name: 'added 9th', intervals: [0, 4, 7, 14] },
  minor6: { label: 'm6', name: 'minor 6th', intervals: [0, 3, 7, 9] },
});

export function rootPitchClass(root) {
  const pitchClass = PITCH_CLASSES[String(root)];
  return Number.isInteger(pitchClass) ? pitchClass : null;
}

/** Pitch classes of a chord, as a sorted set. Order-free, so inversions match. */
export function chordPitchClasses(root, quality) {
  const base = rootPitchClass(root);
  const definition = CHORD_QUALITIES[quality];
  if (base === null || !definition) return null;
  return [...new Set(definition.intervals.map((interval) => (base + interval) % 12))].sort((a, b) => a - b);
}

export function chordSymbol(root, quality) {
  const definition = CHORD_QUALITIES[quality];
  return definition ? `${root}${definition.label}` : null;
}

const PITCH_NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];

/** `Cm` in root position; `Cm/G` when the board wants a specific bass. */
export function slashSymbol(symbol, bassPc, rootPc) {
  if (bassPc === null || bassPc === undefined || bassPc === rootPc) return symbol;
  return `${symbol}/${PITCH_NAMES[((bassPc % 12) + 12) % 12]}`;
}
