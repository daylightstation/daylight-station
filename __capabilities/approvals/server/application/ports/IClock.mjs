/**
 * IClock: now, and the household's time zone (for "end of day" and the day's limits).
 *
 * @module approvals/application/ports/IClock
 */
export class IClock {
  /** @returns {number} epoch milliseconds */
  nowMs() { throw new Error('IClock.nowMs must be implemented'); }

  /** @returns {string} an IANA zone */
  timezone() { throw new Error('IClock.timezone must be implemented'); }
}
export default IClock;
