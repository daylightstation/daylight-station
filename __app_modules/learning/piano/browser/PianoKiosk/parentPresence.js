import { DaylightAPI } from '../../../../../frontend/src/lib/api.mjs';
import { GUEST_PROFILE } from './pianoUser.js';

/**
 * A parent's profile on the shared piano kiosk is a State Gates question:
 * entitlement `piano.adult-profile` (gate `parent.present`), asked for that
 * parent on this kiosk's period `parent-present:<deviceId>`. A child's gate is
 * their schoolwork (`piano.games`); a parent's is presence, which today means
 * the household parent code. This module only collects the answer: the code is
 * checked on the server and the browser never sees the secret.
 */
export const ADULT_PROFILE_CAPABILITY = 'piano.adult-profile';
/** How often a parent's use of the kiosk renews their presence (the server's window is 5 minutes). */
export const RENEW_EVERY_MS = 60_000;
export const DEFAULT_IDLE_MS = 5 * 60_000;

/** This kiosk's id as a period key: the launch URL's `?device=`, or a generic browser id. */
export function presenceDeviceId(kioskDeviceId) {
  const raw = typeof kioskDeviceId === 'string' && kioskDeviceId.trim() ? kioskDeviceId.trim() : 'piano-browser';
  const clean = raw.toLowerCase().replace(/[^a-z0-9._-]/g, '-').replace(/^[^a-z0-9]+/, '').slice(0, 64);
  return clean || 'piano-browser';
}

/**
 * Whether this browser is the shared, open kiosk for this person. It is, unless
 * it is that person's own signed-in browser: no kiosk identity (`?device=`, which
 * every kiosk launch URL carries) and a sign-in token naming them. A kiosk stays
 * open even if a token sits in its storage.
 */
export function isOpenKioskFor(subjectId, { kioskDeviceId = null, signedInUserId = null } = {}) {
  if (kioskDeviceId) return true;
  return !(signedInUserId && signedInUserId === subjectId);
}

/**
 * Whether picking this profile needs a parent's presence first.
 *
 * `status` is the server's `{parents}` list (who the code stands for). Until it
 * has answered, or when it cannot be read, the kiosk fails CLOSED for everyone
 * the roster says School does not gate (`schoolLearner: false`, which the server
 * answers `true` whenever it cannot tell): a child whose games ride on their
 * schoolwork is never affected, and nobody outside that gate walks in for the
 * lack of an answer.
 */
export function requiresParentPresence(user, { status = null, kioskDeviceId = null, signedInUserId = null } = {}) {
  const id = user?.id;
  if (!id || id === GUEST_PROFILE.id) return false;
  if (!isOpenKioskFor(id, { kioskDeviceId, signedInUserId })) return false;
  if (Array.isArray(status?.parents)) return status.parents.includes(id);
  return user.schoolLearner === false;
}

/** The live grant for this parent on this kiosk, or null. Degraded, expired or another kiosk's never counts. */
export function grantedPresence(payload, { subjectId, deviceId, at = Date.now() }) {
  const periodId = `parent-present:${deviceId}`;
  return (payload?.items ?? []).find((item) => item?.capabilityId === ADULT_PROFILE_CAPABILITY
    && item?.subject?.id === subjectId
    && item?.period?.id === periodId
    && item.decision === 'granted'
    && item.degraded !== true
    && item.basisState === 'satisfied'
    && (item.validUntil == null || item.validUntil > at)) ?? null;
}

export function fetchParentPresenceStatus() {
  return DaylightAPI('api/v1/state-gates/parent-code');
}

/** `{ok, validUntil}` or `{ok: false, reason: 'wrong'|'locked', lockedOutUntil?}`; throws on 4xx/5xx. */
export function submitParentCode({ subjectId, deviceId, code }) {
  return DaylightAPI('api/v1/state-gates/parent-code', { subjectId, deviceId, code }, 'POST');
}

export function renewParentPresence({ subjectId, deviceId }) {
  return DaylightAPI('api/v1/state-gates/parent-code/renew', { subjectId, deviceId }, 'POST');
}

/** How often the kiosk asks whether the parent's phone has answered. */
export const PHONE_POLL_MS = 2_000;

/**
 * Ask the parent's enrolled phone (or, with `enrol`, right after a right code,
 * set one up). `{ok: true, requestId, expiresAt}` or `{ok: false, reason}`.
 */
export function askParentPhone({ subjectId, deviceId, enrol = false }) {
  return DaylightAPI('api/v1/state-gates/parent-code/phone', { subjectId, deviceId, enrol }, 'POST');
}

/** `{state: pending|open|refused|expired, validUntil?}` for a request this kiosk made. */
export function pollParentPhone({ requestId, subjectId, deviceId }) {
  const query = new URLSearchParams({ subjectId, deviceId }).toString();
  return DaylightAPI(`api/v1/state-gates/parent-code/phone/${encodeURIComponent(requestId)}?${query}`);
}

export function lockParentPresence({ subjectId, deviceId, reason }) {
  return DaylightAPI('api/v1/state-gates/parent-code/lock', { subjectId, deviceId, reason }, 'POST');
}

/** Ask the gate: the `piano.adult-profile` decision for this parent on this kiosk. */
export async function readAdultProfileDecision({ subjectId, deviceId, at = Date.now() }) {
  const payload = await DaylightAPI(`api/v1/entitlements?${new URLSearchParams({
    capabilityId: ADULT_PROFILE_CAPABILITY, subjectKind: 'learner', subjectId,
    periodKind: 'interval', periodId: `parent-present:${deviceId}`,
  })}`);
  return grantedPresence(payload, { subjectId, deviceId, at });
}
