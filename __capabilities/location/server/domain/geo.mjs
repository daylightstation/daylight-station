/**
 * Plain geometry on the Earth's surface. Pure.
 * @module location/domain/geo
 */

const EARTH_RADIUS_M = 6_371_000;
const METERS_PER_DEGREE_LAT = 111_320;
const toRadians = (degrees) => (degrees * Math.PI) / 180;

/**
 * Great-circle (haversine) distance between two positions, in meters.
 * @param {{lat: number, lng: number}} a
 * @param {{lat: number, lng: number}} b
 */
export function distanceMeters(a, b) {
  const dLat = toRadians(b.lat - a.lat);
  const dLng = toRadians(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2
    + Math.cos(toRadians(a.lat)) * Math.cos(toRadians(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * The square that encloses a circle, as north-east and south-west corners.
 * Close enough for the place sizes used here (50 m to 2 km).
 * @param {{lat: number, lng: number}} center
 * @param {number} radiusM
 */
export function boundingBox(center, radiusM) {
  const dLat = radiusM / METERS_PER_DEGREE_LAT;
  const dLng = radiusM / (METERS_PER_DEGREE_LAT * Math.max(0.01, Math.cos(toRadians(center.lat))));
  const round = (value) => Math.round(value * 1e6) / 1e6;
  return {
    northEastLat: round(Math.min(90, center.lat + dLat)),
    northEastLng: round(Math.min(180, center.lng + dLng)),
    southWestLat: round(Math.max(-90, center.lat - dLat)),
    southWestLng: round(Math.max(-180, center.lng - dLng)),
  };
}
