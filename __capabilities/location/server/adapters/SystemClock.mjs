/**
 * SystemClock: IClock over the process clock, or over an injected `now` for tests.
 * @module location/adapters/SystemClock
 */
import { IClock } from '../application/ports/IClock.mjs';

export class SystemClock extends IClock {
  #now;

  /** @param {{now?: () => number}} [deps] */
  constructor({ now = () => Date.now() } = {}) {
    super();
    this.#now = now;
  }

  now() { return this.#now(); }
}

export default SystemClock;
