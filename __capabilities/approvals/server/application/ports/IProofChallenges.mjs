/**
 * IProofChallenges: a single-use nonce one device signs its decision against
 * (device trust, context `approval:decide`, subject the request id).
 *
 * @module approvals/application/ports/IProofChallenges
 */
export class IProofChallenges {
  /**
   * @param {{deviceId: string, subject: string, ttlMs: number}} _input
   * @returns {{id: string, nonce: string, expiresAt: string}|null}
   */
  issue(_input) { throw new Error('IProofChallenges.issue must be implemented'); }
}
export default IProofChallenges;
