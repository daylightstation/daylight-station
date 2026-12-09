import { InvalidSpokenLineError } from './errors.mjs';

/** The longest line a screen may ask to hear. Prompts are a sentence or two. */
export const MAX_SPOKEN_LINE_CHARS = 300;

/**
 * SpokenLine — the words to be said, in one canonical form.
 *
 * Whitespace is collapsed and the text Unicode-normalized (NFC), so two
 * requests that read the same are the same line (and the same kept clip).
 * Immutable; equality by text.
 */
export class SpokenLine {
  #text;

  constructor(text) {
    this.#text = text;
    Object.freeze(this);
  }

  /** @param {unknown} raw @returns {SpokenLine} */
  static from(raw) {
    if (typeof raw !== 'string') throw new InvalidSpokenLineError('A spoken line must be text', { reason: 'not-text' });
    const text = raw.normalize('NFC').replace(/\s+/g, ' ').trim();
    if (!text) throw new InvalidSpokenLineError('A spoken line cannot be empty', { reason: 'empty' });
    if ([...text].length > MAX_SPOKEN_LINE_CHARS) {
      throw new InvalidSpokenLineError(`A spoken line is at most ${MAX_SPOKEN_LINE_CHARS} characters`, { reason: 'too-long' });
    }
    return new SpokenLine(text);
  }

  get text() { return this.#text; }
  get length() { return [...this.#text].length; }
  equals(other) { return other instanceof SpokenLine && other.text === this.#text; }
}

export default SpokenLine;
