/**
 * GeofenceTransition: the phone crossed the edge of a named place.
 * Pure value object.
 *
 * @module location/domain/GeofenceTransition
 */
import { isoInstant, validCoordinates } from './Point.mjs';
import { PLACE_ID } from './Place.mjs';

export const GEOFENCE_TRANSITIONS = Object.freeze(['enter', 'exit', 'dwell']);
const EVENT_ID = /^[A-Za-z0-9_-]{1,96}$/;

/**
 * Validate one reported geofence event.
 * @param {Object} raw - {id, kind: 'geofence', placeId, transition, at, lat?, lng?, accuracyM?}
 * @returns {{ok: true, event: Readonly<Object>} | {ok: false, id: string|null, reason: string}}
 */
export function parseGeofenceTransition(raw) {
  const id = typeof raw?.id === 'string' ? raw.id : null;
  if (!id || !EVENT_ID.test(id)) return { ok: false, id, reason: 'invalid_id' };
  if (raw.kind !== 'geofence') return { ok: false, id, reason: 'invalid_kind' };
  if (typeof raw.placeId !== 'string' || !PLACE_ID.test(raw.placeId)) return { ok: false, id, reason: 'invalid_place' };
  if (!GEOFENCE_TRANSITIONS.includes(raw.transition)) return { ok: false, id, reason: 'invalid_transition' };
  const at = isoInstant(raw.at);
  if (!at) return { ok: false, id, reason: 'invalid_time' };
  const hasPosition = raw.lat != null || raw.lng != null;
  if (hasPosition && !validCoordinates(raw.lat, raw.lng)) return { ok: false, id, reason: 'invalid_coordinates' };
  const accuracyM = Number.isFinite(raw.accuracyM) && raw.accuracyM >= 0 ? raw.accuracyM : null;
  return {
    ok: true,
    event: Object.freeze({
      id, kind: 'geofence', placeId: raw.placeId, transition: raw.transition, at,
      lat: hasPosition ? raw.lat : null, lng: hasPosition ? raw.lng : null, accuracyM,
    }),
  };
}
