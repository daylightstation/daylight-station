/**
 * The size of one study day, in NEW SENTENCES (design §5, `stretch`).
 *
 * An enrollment's `lessonSize` is the floor: `lessonSize ÷ rungs` sentences a
 * day, every day. `stretch` lets the learner pick a bigger day before they
 * start it, up to `max`, and pays `coinsPerSentence` for each sentence above
 * the floor when the day completes. Pure: no I/O, no clock.
 *
 *   lessonSize: 12        # 3 sentences × 4 rungs — the minimum day
 *   stretch:
 *     max: 10             # the most new sentences the learner may choose
 *     coinsPerSentence: 1 # bonus per sentence above the minimum
 *
 * The choice scales the WHOLE day, as `dailyLimit` always has: a five-sentence
 * day admits five new and reviews up to five at every rung above.
 */

/** Validate a raw `stretch` mapping; returns a list of errors. */
export function stretchErrors(raw, { minimum = null } = {}) {
  const errors = [];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return ['stretch must be a mapping'];
  if (!Number.isInteger(raw.max) || raw.max < 1) errors.push('stretch.max must be an integer >= 1');
  else if (minimum != null && raw.max < minimum) {
    errors.push(`stretch.max (${raw.max}) is below the minimum day of ${minimum} sentences (lessonSize ÷ rungs)`);
  }
  if (raw.coinsPerSentence !== undefined
    && (!Number.isInteger(raw.coinsPerSentence) || raw.coinsPerSentence < 0)) {
    errors.push('stretch.coinsPerSentence must be an integer >= 0');
  }
  return errors;
}

/** Normalised stretch policy, or null when the enrollment offers no choice. */
export function normalizeStretch(raw) {
  if (!raw) return null;
  return { max: raw.max, coinsPerSentence: raw.coinsPerSentence ?? 0 };
}

/** New sentences per day an enrollment requires: `lessonSize ÷ rungs`, at least one. */
export function minimumSentences(lessonSize, rungCount) {
  return Math.max(1, Math.round(lessonSize / Math.max(1, rungCount)));
}

/**
 * The day's size: the learner's choice when stretch allows it and they made
 * one, clamped to [minimum, max]; otherwise the minimum.
 */
export function resolveDaySize({ minimum, stretch = null, chosen = null }) {
  if (!stretch || !Number.isInteger(chosen)) return minimum;
  return Math.min(Math.max(chosen, minimum), Math.max(stretch.max, minimum));
}

/** Bonus coins for a day of `sentences`: each one above the minimum pays `coinsPerSentence`. */
export function stretchBonus({ minimum, stretch = null, sentences }) {
  if (!stretch || !Number.isInteger(sentences)) return 0;
  const size = resolveDaySize({ minimum, stretch, chosen: sentences });
  return Math.max(0, size - minimum) * stretch.coinsPerSentence;
}

/** The choices to offer, smallest first, each with the bonus it would pay. */
export function daySizeOptions({ minimum, stretch = null }) {
  if (!stretch) return [];
  const options = [];
  for (let n = minimum; n <= Math.max(stretch.max, minimum); n += 1) {
    options.push({ sentences: n, bonusCoins: stretchBonus({ minimum, stretch, sentences: n }) });
  }
  return options;
}
