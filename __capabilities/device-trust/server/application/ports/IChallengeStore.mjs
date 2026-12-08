/**
 * IChallengeStore: single-use challenges. `issue` makes the id and a random nonce
 * (32 bytes, base64url). `consume` marks the challenge used in the same
 * synchronous step it reads it: the first consume of an id answers `used: false`,
 * every later one `used: true`, for as long as the store remembers the id (at
 * least until it expires). An unknown or forgotten id answers null. An expired
 * challenge is answered too (with its expiresAtMs), so the caller can tell
 * expired from unknown.
 *
 * @module device-trust/application/ports/IChallengeStore
 */
export class IChallengeStore {
  /**
   * @param {{deviceId: string, context: string, subject: string|null, expiresAtMs: number}} _challenge
   * @returns {{id: string, nonce: string, deviceId: string, context: string, subject: string|null, expiresAtMs: number}}
   */
  issue(_challenge) { throw new Error('IChallengeStore.issue must be implemented'); }

  /**
   * @returns {{used: boolean, challenge: {id: string, nonce: string, deviceId: string, context: string, subject: string|null, expiresAtMs: number}}|null}
   */
  consume(_id) { throw new Error('IChallengeStore.consume must be implemented'); }
}
export default IChallengeStore;
