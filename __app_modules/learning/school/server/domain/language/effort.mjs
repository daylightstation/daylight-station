/**
 * Was a typed answer a TRY? (owner ruling 2026-12-09: "typos are acceptable,
 * ragequitting is not.")
 *
 * The ladder still grades nothing: a wrong answer, a misspelled one, a partial
 * one all clear the rung exactly as before. What it now refuses is an answer
 * that is not an answer — keyboard mashing (`ㅁㄴㅇㄹ`, `hfdskja`) or a token
 * keystroke typed only to make the Submit button work. Refused means NOT
 * WRITTEN: the sentence stays on screen until the learner tries, or asks to be
 * shown it (a reveal is always allowed and is recorded as one).
 *
 * Two sources decide, cheapest first:
 *   1. Code rules, needing no model: no letters at all; Hangul typed as
 *      loose jamo with not one composed syllable (a child who can type Korean
 *      composes syllables; a row of bare consonants is the home row); or one
 *      lone letter for a whole sentence. The judge called a lone `f` filler
 *      but at 0.5–0.68, under the bar — replayed on a learner's real answers,
 *      2026-12-09 — so this one is decided here.
 *   2. The judge's `effort` answer, trusted only when it is confident. A judge
 *      that is missing, slow or failing refuses nothing — an outage must never
 *      lock a learner out of their own day.
 *
 * Pure. Script-based, not language-coded: the jamo rule is about how Hangul is
 * composed, and it is inert for every answer that holds no Hangul.
 */

/** The judge's `effort` options. */
export const EFFORT = Object.freeze({ ATTEMPT: 'attempt', FILLER: 'filler' });

/** How sure the judge must be before its "filler" refuses an answer. */
export const REFUSE_CONFIDENCE = 0.7;

const HANGUL_SYLLABLE = new RegExp('[\\uAC00-\\uD7A3]', 'u');
const HANGUL_JAMO = new RegExp('[\\u1100-\\u11FF\\u3130-\\u318F\\uA960-\\uA97F\\uD7B0-\\uD7FF]', 'u');
/** A one-letter answer is a token only against a sentence at least this long. */
const TOKEN_MIN_EXPECTED = 4;
const letterCount = (text) => (String(text ?? '').match(/\p{L}/gu) ?? []).length;

/**
 * The code rules alone. Returns a reason string, or null when the answer is
 * not filler by code (which says nothing about whether it is a try).
 * @param {string} given
 * @param {string|null} [expected] the sentence being answered; without it the
 *   lone-letter rule does not apply.
 * @returns {null|'no-letters'|'loose-jamo'|'token'}
 */
export function fillerByCode(given, expected = null) {
  const text = String(given ?? '').trim();
  if (!text) return null; // blank is refused before it gets here
  if (!/\p{L}/u.test(text)) return 'no-letters';
  if (HANGUL_JAMO.test(text) && !HANGUL_SYLLABLE.test(text)) return 'loose-jamo';
  if (letterCount(text) === 1 && letterCount(expected) >= TOKEN_MIN_EXPECTED) return 'token';
  return null;
}

/**
 * The verdict on one typed answer.
 * @param {{given: string, expected?: string|null, judgement?: {effort?: string|null, effortConfidence?: number|null}|null}} args
 * @returns {{refused: false} | {refused: true, reason: string}}
 */
export function effortVerdict({ given, expected = null, judgement = null }) {
  const byCode = fillerByCode(given, expected);
  if (byCode) return { refused: true, reason: byCode };
  if (judgement?.effort === EFFORT.FILLER
    && Number.isFinite(judgement.effortConfidence)
    && judgement.effortConfidence >= REFUSE_CONFIDENCE) {
    return { refused: true, reason: 'filler' };
  }
  return { refused: false };
}
