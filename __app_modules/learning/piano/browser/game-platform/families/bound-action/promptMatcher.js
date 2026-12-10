/** Which action slot, if any, the held keys answer. Pure. */

const pitchClass = (note) => ((note % 12) + 12) % 12;

const sameSet = (a, b) => {
  const left = new Set(a);
  const right = new Set(b);
  return left.size === right.size && [...left].every((value) => right.has(value));
};

function answers(held, prompt) {
  if (prompt.kind === 'staff') return sameSet(held, prompt.pitches);
  if (!sameSet(held.map(pitchClass), prompt.pitchClasses)) return false;
  // `bass` is a pitch class, and 0 (C) is a real one.
  return prompt.bass == null || pitchClass(Math.min(...held)) === prompt.bass;
}

/**
 * @param {number[]} heldNotes MIDI notes
 * @param {Object<string, object>} prompts `dealPrompts` output
 * @returns {string|null} slot id
 */
export function matchPrompt(heldNotes, prompts) {
  if (!heldNotes.length || !prompts) return null;
  return Object.keys(prompts).find((id) => answers(heldNotes, prompts[id])) ?? null;
}

export default matchPrompt;
