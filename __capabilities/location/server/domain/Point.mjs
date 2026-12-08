/**
 * Point: one position a phone reported.
 *
 * Pure value object. `at` is an ISO UTC instant; coordinates are WGS84 degrees.
 * Every optional reading is `null` when the phone did not measure it, never 0,
 * so a store never mistakes "unknown" for "at sea level" or "standing still".
 *
 * @module location/domain/Point
 */

export const POINT_KINDS = Object.freeze(['fix', 'heartbeat']);
const POINT_ID = /^[A-Za-z0-9_-]{1,96}$/;

const finiteOrNull = (value) => (value == null ? null : (Number.isFinite(value) ? value : undefined));

/**
 * Normalize an ISO instant, or null when it does not parse.
 * @param {unknown} value
 * @returns {string|null}
 */
export function isoInstant(value) {
  if (typeof value !== 'string' || !value) return null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
}

/** Whether a latitude and longitude are a real place on Earth. */
export function validCoordinates(lat, lng) {
  return Number.isFinite(lat) && Math.abs(lat) <= 90 && Number.isFinite(lng) && Math.abs(lng) <= 180;
}

/**
 * Validate one reported point.
 * @param {Object} raw
 * @returns {{ok: true, point: Readonly<Object>} | {ok: false, id: string|null, reason: string}}
 */
export function parsePoint(raw) {
  const id = typeof raw?.id === 'string' ? raw.id : null;
  if (!id || !POINT_ID.test(id)) return { ok: false, id, reason: 'invalid_id' };
  const at = isoInstant(raw.at);
  if (!at) return { ok: false, id, reason: 'invalid_time' };
  if (!validCoordinates(raw.lat, raw.lng)) return { ok: false, id, reason: 'invalid_coordinates' };
  const accuracyM = finiteOrNull(raw.accuracyM);
  const altitudeM = finiteOrNull(raw.altitudeM);
  const speedMps = finiteOrNull(raw.speedMps);
  const bearing = finiteOrNull(raw.bearing);
  const battery = finiteOrNull(raw.battery);
  if ([accuracyM, altitudeM, speedMps, bearing, battery].includes(undefined)) {
    return { ok: false, id, reason: 'invalid_reading' };
  }
  if (accuracyM != null && accuracyM < 0) return { ok: false, id, reason: 'invalid_reading' };
  if (speedMps != null && speedMps < 0) return { ok: false, id, reason: 'invalid_reading' };
  if (battery != null && (battery < 0 || battery > 1)) return { ok: false, id, reason: 'invalid_reading' };
  const kind = raw.kind == null ? 'fix' : raw.kind;
  if (!POINT_KINDS.includes(kind)) return { ok: false, id, reason: 'invalid_kind' };
  return {
    ok: true,
    point: Object.freeze({ id, at, lat: raw.lat, lng: raw.lng, accuracyM, altitudeM, speedMps, bearing, battery, kind }),
  };
}

/**
 * The newest instant among points, or null for none.
 * @param {Array<{at: string}>} points
 * @returns {string|null}
 */
export function newestAt(points) {
  let newest = null;
  for (const point of points ?? []) {
    if (point?.at && (!newest || point.at > newest)) newest = point.at;
  }
  return newest;
}
