/**
 * IApproverDirectory: the household's people and their devices, as approvals
 * needs them.
 *
 * @module approvals/application/ports/IApproverDirectory
 */
export class IApproverDirectory {
  /**
   * The user's devices that can sign a decision at this strength (an active
   * device-trust key of that purpose).
   * @param {string} _userId
   * @param {'device'|'biometric'} _strength
   * @returns {Promise<string[]>}
   */
  async devicesFor(_userId, _strength) { throw new Error('IApproverDirectory.devicesFor must be implemented'); }

  /** A name to show for a user (falls back to the id). @returns {string} */
  displayName(_userId) { throw new Error('IApproverDirectory.displayName must be implemented'); }
}
export default IApproverDirectory;
