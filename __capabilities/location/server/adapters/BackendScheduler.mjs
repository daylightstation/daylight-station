/**
 * BackendScheduler: IScheduler over the backend's injected application
 * scheduler (`after(delayMs, task)` returning a cancel function).
 * @module location/adapters/BackendScheduler
 */
import { IScheduler } from '../application/ports/IScheduler.mjs';

export class BackendScheduler extends IScheduler {
  #scheduler;

  /** @param {{scheduler: {after: (delayMs: number, task: Function) => Function}}} deps */
  constructor({ scheduler }) {
    super();
    if (typeof scheduler?.after !== 'function') throw new TypeError('BackendScheduler requires a scheduler with after()');
    this.#scheduler = scheduler;
  }

  after(delayMs, task) {
    const cancel = this.#scheduler.after(delayMs, task);
    return typeof cancel === 'function' ? cancel : () => {};
  }
}

export default BackendScheduler;
