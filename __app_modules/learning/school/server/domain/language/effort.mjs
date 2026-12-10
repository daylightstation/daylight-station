/**
 * Was a typed answer a GOOD-FAITH TRY? (owner rulings 2026-12-09: "typos are
 * acceptable, ragequitting is not" and "a good faith effort counts, 1 word
 * out of 5 is lazy.")
 *
 * The ladder still grades nothing: a wrong answer or a misspelled one clears
 * the rung exactly as before. What it refuses is an answer that is not a try
 * at the sentence: keyboard mashing (`ㅁㄴㅇㄹ`, `hfdskja`), a token keystroke
 * typed only to make the Submit button work, or a word or two of a longer
 * sentence. Refused means NOT WRITTEN: the sentence stays on screen until the
 * learner tries, or asks to be shown it (a reveal is always allowed and is
 * recorded as one).
 *
 * Two sources decide, cheapest first:
 *   1. Code rules, needing no model:
 *      - no letters or digits at all;
 *      - Hangul typed mostly as loose jamo: at least as many bare jamo as
 *        composed syllables (a child who can type Korean composes syllables;
 *        a row of bare consonants is the home row, and `ㅓㅗㅎㅁㄹ디` is the
 *        home row with one syllable fallen out of it). One stray jamo at the
 *        end of a real answer (`괜찮ㅇ`) still passes;
 *      - too little of the sentence (COVERAGE). Measured in letters and
 *        digits against the model, with its bracketed optional parts left
 *        out. A transcription answer (the sentence itself, which is fixed)
 *        must cover half of it. A meaning answer (in the learner's own words)
 *        only a quarter, because an honest paraphrase is often shorter than
 *        the model: replayed on real answers, "Are you okay?" for "Are you
 *        feeling all right?" sits at 0.48 and "She is 26." for "She's
 *        twenty-six (26)." near 0.4, while `the`, `are` and `i'm` against
 *        five-word sentences sit under 0.25.
 *   2. The judge's `effort` answer, trusted only when it is confident. A judge
 *      that is missing, slow or failing refuses only by code — an outage must
 *      never lock a learner out of their own day.
 *
 * Pure. Role-based, not language-coded: the caller says whether the answer is
 * a transcription or a meaning; the jamo rule is about how Hangul is composed
 * and is inert for every answer that holds no Hangul.
 */

/** The judge's `effort` options. */
export const EFFORT = Object.freeze({ ATTEMPT: 'attempt', FILLER: 'filler' });

/** How sure the judge must be before its "filler" refuses an answer. */
export const REFUSE_CONFIDENCE = 0.7;

/** What the answer is: the sentence itself, or its meaning in other words. */
export const ANSWER_KIND = Object.freeze({ TRANSCRIPTION: 'transcription', MEANING: 'meaning' });

/** The least share of the model sentence an answer must cover, by kind. */
export const MIN_COVERAGE = Object.freeze({
  [ANSWER_KIND.TRANSCRIPTION]: 0.5,
  [ANSWER_KIND.MEANING]: 0.25,
});

const HANGUL_SYLLABLES = new RegExp('[\\uAC00-\\uD7A3]', 'gu');
const HANGUL_JAMO = new RegExp('[\\u1100-\\u11FF\\u3130-\\u318F\\uA960-\\uA97F\\uD7B0-\\uD7FF]', 'gu');
const countOf = (text, re) => (text.match(re) ?? []).length;
const lettersAndDigits = (text) => (String(text ?? '').match(/[\p{L}\p{N}]/gu) ?? []).length;
/** The model without its optional parts: `Yes, I am [a student].`, `twenty-six (26)`. */
const required = (expected) => String(expected ?? '').replace(/\[[^\]]*\]|\([^)]*\)/gu, ' ');

/**
 * How much of the model sentence the answer covers, 0..1+, or null when there
 * is no model to measure against.
 */
export function coverage(given, expected) {
  const want = lettersAndDigits(required(expected));
  if (!want) return null;
  return lettersAndDigits(given) / want;
}

/**
 * The code rules alone. Returns a reason string, or null when the answer is
 * not filler by code (which says nothing about whether it is a try).
 * @param {string} given
 * @param {string|null} [expected] the model sentence; without it the coverage
 *   rule does not apply.
 * @param {'transcription'|'meaning'|null} [kind] what the answer is; without
 *   it the coverage rule does not apply.
 * @returns {null|'no-letters'|'loose-jamo'|'too-short'}
 */
export function fillerByCode(given, expected = null, kind = null) {
  const text = String(given ?? '').trim();
  if (!text) return null; // blank is refused before it gets here
  if (!/[\p{L}\p{N}]/u.test(text)) return 'no-letters';
  const jamo = countOf(text, HANGUL_JAMO);
  if (jamo > 0 && jamo >= countOf(text, HANGUL_SYLLABLES)) return 'loose-jamo';
  const floor = MIN_COVERAGE[kind];
  const covered = coverage(text, expected);
  if (floor != null && covered != null && covered < floor) return 'too-short';
  return null;
}

/**
 * The verdict on one typed answer.
 * @param {{given: string, expected?: string|null, kind?: 'transcription'|'meaning'|null,
 *   judgement?: {effort?: string|null, effortConfidence?: number|null}|null}} args
 * @returns {{refused: false} | {refused: true, reason: string}}
 */
export function effortVerdict({ given, expected = null, kind = null, judgement = null }) {
  const byCode = fillerByCode(given, expected, kind);
  if (byCode) return { refused: true, reason: byCode };
  if (judgement?.effort === EFFORT.FILLER
    && Number.isFinite(judgement.effortConfidence)
    && judgement.effortConfidence >= REFUSE_CONFIDENCE) {
    return { refused: true, reason: 'filler' };
  }
  return { refused: false };
}
