/**
 * Staff vocabulary: the notes of a staff token and how a note is named. Pure;
 * knows nothing about boards or squares.
 */

/** A staff token is one MIDI note or a list of them. */
export const staffTokenNotes = (token) => (Array.isArray(token) ? token : [token]).filter(Number.isFinite);

const LETTERS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

/** Letter name of a MIDI note, without its octave — what a badge has room for. */
export function noteLetter(midi) {
  if (Array.isArray(midi)) return midi.map(noteLetter).filter(Boolean).join('–');
  if (!Number.isFinite(midi)) return null;
  return LETTERS[((midi % 12) + 12) % 12];
}

/** Letter name with its octave number, for anywhere that has the room. */
export function noteName(midi) {
  if (Array.isArray(midi)) return midi.map(noteName).filter(Boolean).join('–');
  if (!Number.isFinite(midi)) return null;
  return `${noteLetter(midi)}${Math.floor(midi / 12) - 1}`;
}
