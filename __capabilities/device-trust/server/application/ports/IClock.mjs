/**
 * IClock: now, in milliseconds since the epoch.
 *
 * @module device-trust/application/ports/IClock
 */
export class IClock {
  /** @returns {number} */
  nowMs() { throw new Error('IClock.nowMs must be implemented'); }
}
export default IClock;
