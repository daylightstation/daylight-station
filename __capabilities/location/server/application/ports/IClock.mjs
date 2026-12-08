/**
 * IClock: the current time, so use cases never read an ambient clock.
 * @module location/application/ports/IClock
 */
export class IClock {
  /** @returns {number} epoch milliseconds */
  now() { throw new Error('IClock.now must be implemented'); }
}
export default IClock;
