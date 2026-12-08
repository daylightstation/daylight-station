/**
 * ILocationTimelineSource: what the location store knows about a user's past,
 * and the store's copy of the household's named places.
 *
 * Every method answers a result object and never throws for a store outage:
 *   {kind: 'ok', ...} | {kind: 'unconfigured'} | {kind: 'unavailable', reason?, retryAfterSeconds?}
 * `unconfigured` means the user has no store account set up; `unavailable` means
 * the store could not answer now (`reason: 'auth'` when it refused the credential).
 * Windows are ISO UTC instants; they include `from` and exclude `to`.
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

  /**
   * The stays the store detected in a window. `sourceKey` names the store
   * account they came from, so saved history from an earlier account is kept apart.
   * @param {{user: string, from: string, to: string}} _query
   * @returns {Promise<{kind: 'ok', sourceKey: string, stays: Array<Object>} | {kind: 'unconfigured'} | {kind: 'unavailable'}>}
   *   stays: domain Stays (id, placeName, arrivalAt, departureAt, lat, lng)
   */
  async stays(_query) { throw new Error('ILocationTimelineSource.stays must be implemented'); }

  /**
   * The path travelled in a window, as continuous segments of `{at, lat, lng}`.
   * @param {{user: string, from: string, to: string}} _query
   * @returns {Promise<{kind: 'ok', segments: Array<Array<{at: string, lat: number, lng: number}>>} | {kind: 'unconfigured'} | {kind: 'unavailable'}>}
   */
  async trail(_query) { throw new Error('ILocationTimelineSource.trail must be implemented'); }

  /**
   * Bring the store's copy of the user's named places in line with the household
   * list. Only copies this capability made (the given `mirrorId`s and
   * `retiredIds`) are edited or deleted; places named by hand in the store are left alone.
   * @param {{user: string,
   *   places: Array<{placeId: string, name: string, lat: number, lng: number, radiusM: number, mirrorId: string|null}>,
   *   retiredIds: string[]}} _desired
   * @returns {Promise<{kind: 'ok', mirrorIds: Object<string, string>} | {kind: 'unconfigured'} | {kind: 'unavailable', reason?: string}>}
   *   mirrorIds: placeId → the store's id for its copy
   */
  async mirrorNamedPlaces(_desired) { throw new Error('ILocationTimelineSource.mirrorNamedPlaces must be implemented'); }
}
export default ILocationTimelineSource;
