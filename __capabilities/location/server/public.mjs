/**
 * Location capability: the only entry other owners import.
 * Spec of the surface: __docs/reference/integrations/location.md.
 *
 * @typedef {import('./application/contracts/locationHistory.mjs').ReadLocationHistory} ReadLocationHistory
 * @typedef {import('./application/contracts/locationHistory.mjs').LocationHistoryResult} LocationHistoryResult
 * @typedef {import('./application/contracts/locationHistory.mjs').Waypoint} Waypoint
 * @typedef {import('./application/contracts/locationHistory.mjs').RoutePoint} RoutePoint
 */
export { createLocationModule } from './composition.mjs';
export { LOCATION_LIFELOG_SOURCES } from './domain/LifelogSources.mjs';
