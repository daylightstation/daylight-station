/**
 * Location history contract: the shape other owners (Life's day view, the
 * lifelog) read a user's past locations in. Published through `public.mjs`.
 *
 * @typedef {{ at: string, latitude: number, longitude: number }} RoutePoint
 * @typedef {{ id: string, placeName: string, arrivalAt: string, departureAt: string,
 * latitude: number, longitude: number }} Waypoint
 * @typedef {{ username: string, from: string, to: string, includeRoutes: boolean }} LocationWindow
 * @typedef {{ kind: 'ok', sourceKey: string, waypoints: Waypoint[], routes: RoutePoint[][] }
 * | { kind: 'unconfigured' | 'unavailable' }} LocationHistoryResult
 * @typedef {(query: LocationWindow) => Promise<LocationHistoryResult>} ReadLocationHistory
 *
 * Windows use ISO UTC instants and include the start but exclude the end.
 * Waypoints may overlap either boundary and come in arrival order. Each route
 * contains continuous observations. The opaque source key identifies the store
 * account the waypoints came from, for reconciling saved history.
 *
 * @module location/application/contracts/locationHistory
 */

/**
 * A domain Stay as a published Waypoint.
 * @returns {Waypoint}
 */
export function toWaypoint(stay) {
  return {
    id: stay.id, placeName: stay.placeName, arrivalAt: stay.arrivalAt, departureAt: stay.departureAt,
    latitude: stay.lat, longitude: stay.lng,
  };
}

/**
 * A trail point as a published RoutePoint.
 * @returns {RoutePoint}
 */
export function toRoutePoint(point) {
  return { at: point.at, latitude: point.lat, longitude: point.lng };
}

/**
 * A timeline read as a LocationHistoryResult.
 * @param {{kind: string, sourceKey?: string, stays?: Object[], trail?: Object[][]}} timeline
 * @returns {LocationHistoryResult}
 */
export function toLocationHistoryResult(timeline) {
  if (timeline?.kind !== 'ok') return { kind: timeline?.kind === 'unconfigured' ? 'unconfigured' : 'unavailable' };
  return {
    kind: 'ok',
    sourceKey: timeline.sourceKey,
    waypoints: timeline.stays.map(toWaypoint),
    routes: timeline.trail.map((segment) => segment.map(toRoutePoint)),
  };
}
