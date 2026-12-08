/**
 * IngestBatch: one upload from a phone, as the location API receives it.
 *
 * A structurally broken batch (no batch id, not a list, too large) is refused
 * whole. Otherwise each point and event is checked on its own: a bad one is
 * listed in `rejected` and the rest go on. Pure.
 *
 * @module location/domain/IngestBatch
 */
import { parsePoint } from './Point.mjs';
import { parseGeofenceTransition } from './GeofenceTransition.mjs';

export const INGEST_LIMITS = Object.freeze({ maxPoints: 500, maxEvents: 50 });
export const BATCH_ID = /^[A-Za-z0-9_-]{8,64}$/;
const SOURCE_ID = /^[A-Za-z0-9._-]{1,64}$/;
const PROFILES = new Set(['balanced', 'precise']);
const PERMISSION_KEYS = ['fine', 'background', 'activity', 'notifications', 'batteryExempt', 'locationOn'];

const shortText = (value, max = 64) => (typeof value === 'string' && value && value.length <= max ? value : null);

/** The client report, reduced to known fields of the right type. */
function readClient(raw) {
  const client = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const permissions = {};
  for (const key of PERMISSION_KEYS) {
    if (typeof client.permissions?.[key] === 'boolean') permissions[key] = client.permissions[key];
  }
  return Object.freeze({
    app: shortText(client.app),
    profile: PROFILES.has(client.profile) ? client.profile : null,
    activity: shortText(client.activity, 32),
    permissions: Object.freeze(permissions),
    onHomeWifi: typeof client.onHomeWifi === 'boolean' ? client.onHomeWifi : null,
    queueDepth: Number.isSafeInteger(client.queueDepth) && client.queueDepth >= 0 ? client.queueDepth : null,
    share: shortText(client.share, 96),
  });
}

/**
 * @param {unknown} body
 * @returns {{ok: false, error: 'invalid_batch'|'too_large', message: string}
 *   | {ok: true, batch: Readonly<{batchId: string, sourceId: string, client: Object, points: Object[], events: Object[]}>,
 *      rejected: Array<{id: string|null, reason: string}>}}
 */
export function parseIngestBatch(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, error: 'invalid_batch', message: 'The body must be a JSON object' };
  }
  if (typeof body.batchId !== 'string' || !BATCH_ID.test(body.batchId)) {
    return { ok: false, error: 'invalid_batch', message: 'batchId must be 8-64 of A-Z a-z 0-9 _ -' };
  }
  if (typeof body.deviceId !== 'string' || !SOURCE_ID.test(body.deviceId)) {
    return { ok: false, error: 'invalid_batch', message: 'deviceId must be 1-64 of A-Z a-z 0-9 . _ -' };
  }
  const rawPoints = body.points ?? [];
  const rawEvents = body.events ?? [];
  if (!Array.isArray(rawPoints) || !Array.isArray(rawEvents)) {
    return { ok: false, error: 'invalid_batch', message: 'points and events must be lists' };
  }
  if (rawPoints.length > INGEST_LIMITS.maxPoints || rawEvents.length > INGEST_LIMITS.maxEvents) {
    return {
      ok: false, error: 'too_large',
      message: `At most ${INGEST_LIMITS.maxPoints} points and ${INGEST_LIMITS.maxEvents} events per batch`,
    };
  }

  const rejected = [];
  const points = [];
  const pointIds = new Set();
  for (const raw of rawPoints) {
    const parsed = parsePoint(raw);
    if (!parsed.ok) { rejected.push({ id: parsed.id, reason: parsed.reason }); continue; }
    if (pointIds.has(parsed.point.id)) { rejected.push({ id: parsed.point.id, reason: 'repeated_id' }); continue; }
    pointIds.add(parsed.point.id);
    points.push(parsed.point);
  }
  const events = [];
  const eventIds = new Set();
  for (const raw of rawEvents) {
    const parsed = parseGeofenceTransition(raw);
    if (!parsed.ok) { rejected.push({ id: parsed.id, reason: parsed.reason }); continue; }
    if (eventIds.has(parsed.event.id)) { rejected.push({ id: parsed.event.id, reason: 'repeated_id' }); continue; }
    eventIds.add(parsed.event.id);
    events.push(parsed.event);
  }
  points.sort((a, b) => a.at.localeCompare(b.at));
  events.sort((a, b) => a.at.localeCompare(b.at));

  return {
    ok: true,
    batch: Object.freeze({
      batchId: body.batchId, sourceId: body.deviceId, client: readClient(body.client),
      points: Object.freeze(points), events: Object.freeze(events),
    }),
    rejected,
  };
}
