/**
 * Which inputs can no longer be played, for the planner's `cannot_play` mark.
 * A finding is only a source's definite "no such item" (ContentPlayability's
 * `missing`); an unreachable source or a failed check is unknown and never
 * flagged. Answers are kept for ten minutes, so a table read asks each source
 * about an input at most once in that time, and checks run side by side.
 */
const ANSWER_KEPT_MS = 10 * 60 * 1000;

export class UnplayableInputs {
  constructor({ playability, clock = () => Date.now(), logger = null }) {
    this.playability = playability;
    this.clock = clock;
    this.logger = logger;
    this.answers = new Map();
  }

  /** A Set of the given inputs found missing. */
  async find(inputs) {
    if (!this.playability) {
      return new Set();
    }
    const distinct = [...new Set(inputs.filter((input) => typeof input === 'string' && input))];
    const states = await Promise.all(distinct.map((input) => this.stateOf(input)));
    return new Set(distinct.filter((input, index) => states[index] === 'missing'));
  }

  stateOf(input) {
    const now = this.toMs(this.clock());
    const kept = this.answers.get(input);
    if (kept && now - kept.at <= ANSWER_KEPT_MS) {
      return kept.state;
    }
    const state = this.ask(input);
    this.answers.set(input, { at: now, state });
    return state;
  }

  async ask(input) {
    try {
      const { state } = await this.playability.canPlay(input);
      return state;
    } catch (error) {
      this.logger?.debug?.('agenda.table.playability_unknown', { input, reason: error?.message });
      return 'unknown';
    }
  }

  toMs(value) {
    return value instanceof Date ? value.getTime() : value;
  }
}
