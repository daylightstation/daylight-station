/**
 * Which inputs can no longer be played, for the planner's `cannot_play` mark.
 * A finding is only a source's definite "no such item" (ContentPlayability's
 * `missing`); an unreachable source, a failed check or one that does not
 * answer in time is unknown and never flagged.
 *
 * Settled answers are kept for ten minutes, so a table read asks each source
 * about an input at most once in that time. A check that times out is not
 * kept, and is asked again on the next read. At most six checks run at once.
 * Answers are kept per household, and expired ones are dropped on each read.
 */
const ANSWER_KEPT_MS = 10 * 60 * 1000;
const CHECK_TIMEOUT_MS = 1500;
const CHECKS_AT_ONCE = 6;
const TIMED_OUT = Symbol('timed out');

function toMs(value) {
  return value instanceof Date ? value.getTime() : value;
}

function answerKey(householdId, input) {
  return `${householdId}|${input}`;
}

export class UnplayableInputs {
  constructor({ playability, clock = () => Date.now(), logger = null, timeoutMs = CHECK_TIMEOUT_MS }) {
    this.playability = playability;
    this.clock = clock;
    this.logger = logger;
    this.timeoutMs = timeoutMs;
    this.answers = new Map();
  }

  /** A Set of the given inputs found missing, for one household. */
  async find(inputs, { householdId = '' } = {}) {
    if (!this.playability) {
      return new Set();
    }
    this.dropExpired();
    const distinct = [...new Set(inputs.filter((input) => typeof input === 'string' && input))];
    const states = new Map();
    const unknown = [];
    for (const input of distinct) {
      const kept = this.answers.get(answerKey(householdId, input))?.state;
      if (kept) {
        states.set(input, kept);
      } else {
        unknown.push(input);
      }
    }
    await this.askAll({ householdId, inputs: unknown, states });
    return new Set(distinct.filter((input) => states.get(input) === 'missing'));
  }

  dropExpired() {
    const now = toMs(this.clock());
    for (const [key, kept] of this.answers) {
      if (now - kept.at > ANSWER_KEPT_MS) {
        this.answers.delete(key);
      }
    }
  }

  /** Asks the sources, at most CHECKS_AT_ONCE at a time. */
  async askAll({ householdId, inputs, states }) {
    let next = 0;
    const worker = async () => {
      while (next < inputs.length) {
        const input = inputs[next];
        next += 1;
        states.set(input, await this.ask(householdId, input));
      }
    };
    const workers = Array.from({ length: Math.min(CHECKS_AT_ONCE, inputs.length) }, worker);
    await Promise.all(workers);
  }

  async ask(householdId, input) {
    let timer;
    const timeout = new Promise((resolve) => {
      timer = setTimeout(() => resolve(TIMED_OUT), this.timeoutMs);
    });
    try {
      const answer = await Promise.race([this.playability.canPlay(input), timeout]);
      if (answer === TIMED_OUT) {
        this.logger?.debug?.('agenda.table.playability_timeout', { input });
        return 'unknown';
      }
      const state = answer?.state ?? 'unknown';
      this.answers.set(answerKey(householdId, input), { at: toMs(this.clock()), state });
      return state;
    } catch (error) {
      this.logger?.debug?.('agenda.table.playability_unknown', { input, reason: error?.message });
      return 'unknown';
    } finally {
      clearTimeout(timer);
    }
  }
}
