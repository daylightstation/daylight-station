/**
 * ILocationTimelineSource: what the location store knows about a user's past.
 *
 * Every method answers a result object and never throws for a store outage:
 *   {kind: 'ok', ...} | {kind: 'unconfigured'} | {kind: 'unavailable', reason?, retryAfterSeconds?}
 * `unconfigured` means the user has no store account set up; `unavailable` means
 * the store could not answer now (`reason: 'auth'` when it refused the credential).
 *
 * @module location/application/ports/ILocationTimelineSource
 */
export class ILocationTimelineSource {
  /**
   * The newest point stored for the user at or after `since`.
   * @param {{user: string, since: string}} _query - since: ISO instant
   * @returns {Promise<{kind: 'ok', at: string|null} | {kind: 'unconfigured'} | {kind: 'unavailable', reason?: string}>}
   */
  async lastPointAt(_query) { throw new Error('ILocationTimelineSource.lastPointAt must be implemented'); }
}
export default ILocationTimelineSource;
