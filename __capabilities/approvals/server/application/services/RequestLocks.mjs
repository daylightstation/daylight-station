/**
 * RequestLocks: one change at a time per request in this process, so a press and
 * the tick cannot both read the same version and write over each other.
 *
 * @module approvals/application/services/RequestLocks
 */
export class RequestLocks {
  #tails = new Map();

  /** Runs `task` after every earlier task for this key settled. */
  run(key, task) {
    const previous = this.#tails.get(key) ?? Promise.resolve();
    const next = previous.catch(() => {}).then(task);
    this.#tails.set(key, next);
    return next.finally(() => {
      if (this.#tails.get(key) === next) this.#tails.delete(key);
    });
  }
}

export default RequestLocks;
