/**
 * SpeechBudget — the most one voice account may cost, per day and per month,
 * in US dollars. A spend that would cross either limit is refused: the
 * household is never surprised by a speech bill.
 *
 * A limit of 0 means "nothing new may be made" (kept clips still play).
 * Immutable.
 */
export const DEFAULT_SPEECH_BUDGET = Object.freeze({ dailyUsd: 0.5, monthlyUsd: 5 });

/** The share of a limit at which a warning is logged, once per period. */
export const BUDGET_WARN_SHARE = 0.8;

const limit = (value, fallback) => {
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
};

export class SpeechBudget {
  #dailyUsd; #monthlyUsd;

  constructor({ dailyUsd, monthlyUsd } = {}) {
    this.#dailyUsd = limit(dailyUsd, DEFAULT_SPEECH_BUDGET.dailyUsd);
    this.#monthlyUsd = limit(monthlyUsd, DEFAULT_SPEECH_BUDGET.monthlyUsd);
    Object.freeze(this);
  }

  get dailyUsd() { return this.#dailyUsd; }
  get monthlyUsd() { return this.#monthlyUsd; }

  /**
   * @param {{dayUsd: number, monthUsd: number}} spent so far this period
   * @param {number} costUsd what the next line would add
   * @returns {{allowed: boolean, period: 'day'|'month'|null}} the period that refuses it, if any
   */
  check(spent, costUsd) {
    const cost = Math.max(0, Number(costUsd) || 0);
    if ((spent?.dayUsd ?? 0) + cost > this.#dailyUsd) return { allowed: false, period: 'day' };
    if ((spent?.monthUsd ?? 0) + cost > this.#monthlyUsd) return { allowed: false, period: 'month' };
    return { allowed: true, period: null };
  }

  /** Periods whose spend has just crossed the warning share. */
  crossedWarning(before, after) {
    const crossed = [];
    if (before.dayUsd < this.#dailyUsd * BUDGET_WARN_SHARE && after.dayUsd >= this.#dailyUsd * BUDGET_WARN_SHARE) crossed.push('day');
    if (before.monthUsd < this.#monthlyUsd * BUDGET_WARN_SHARE && after.monthUsd >= this.#monthlyUsd * BUDGET_WARN_SHARE) crossed.push('month');
    return crossed;
  }
}

export default SpeechBudget;
