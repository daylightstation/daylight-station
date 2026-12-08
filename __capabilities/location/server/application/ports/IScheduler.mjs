/**
 * IScheduler: run work later, so use cases never touch global timers.
 * @module location/application/ports/IScheduler
 */
export class IScheduler {
  /**
   * Run `task` once after `delayMs`.
   * @param {number} _delayMs
   * @param {() => unknown} _task
   * @returns {() => void} cancels it
   */
  after(_delayMs, _task) { throw new Error('IScheduler.after must be implemented'); }
}
export default IScheduler;
