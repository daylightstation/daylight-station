/**
 * Checks a six-digit parent code against the household's secret. The secret
 * never leaves the adapter; the application only learns which step matched.
 */
export class IParentCodeVerifier {
  /** @returns {Promise<boolean>} whether a secret is configured for the household */
  async isConfigured(_householdId) { throw new Error('IParentCodeVerifier.isConfigured must be implemented'); }
  /**
   * @param {string} _householdId
   * @param {string} _code six digits
   * @param {number[]} _steps the time steps that may match, newest first
   * @returns {Promise<number|null>} the matched step, or null
   */
  async matchStep(_householdId, _code, _steps) { throw new Error('IParentCodeVerifier.matchStep must be implemented'); }
}
export default IParentCodeVerifier;
