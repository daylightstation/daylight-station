/**
 * ILocationStore: where accepted points are kept for good. The store skips a
 * point it already holds, so a resent batch is safe.
 *
 * @module location/application/ports/ILocationStore
 */
export class ILocationStore {
  /**
   * Store points for a user from one source (one install kind of the phone app).
   * @param {{user: string, sourceId: string, points: Array<Object>}} _input - domain Points, at most 500
   * @returns {Promise<{kind: 'ok', saved: number, duplicate: number, filtered: number}
   *   | {kind: 'unconfigured'}
   *   | {kind: 'unavailable', reason?: string, retryAfterSeconds?: number}
   *   | {kind: 'rejected', status?: number}>}
   */
  async ingest(_input) { throw new Error('ILocationStore.ingest must be implemented'); }
}
export default ILocationStore;
