/**
 * ApprovalTerms: what an approver grants. Exactly one of
 *
 *   minutes  a whole number of minutes from the decision
 *   until    `end_of_day` (the next local midnight in the household's zone) or an
 *            ISO-8601 time with its offset
 *
 * and, optionally, `scope: {contentId, label}`, the one item the request named.
 * State Gates enforces the time through the grant's `validUntil`; scope stays on
 * the request for a consumer that reads the grants route.
 *
 * Pure: the caller passes the time and the zone.
 *
 * @module approvals/domain/ApprovalTerms
 */
import moment from 'moment-timezone';
import { ApprovalError } from './ApprovalError.mjs';

export const TERM_FIELDS = Object.freeze(['minutes', 'until', 'scope']);
export const UNTIL_END_OF_DAY = 'end_of_day';
const ISO_WITH_OFFSET = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/;
const CONTENT_ID = /^[^\n\r]{1,200}$/;
const MAX_MINUTES = 24 * 60;

function isPlainObject(value) {
  return value != null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * The terms in their one written form (the form the phone signs), or a thrown
 * ApprovalError TERMS_INVALID. Unknown keys, both or neither of minutes/until,
 * and non-integer minutes are refused.
 * @param {unknown} raw
 * @returns {{minutes?: number, until?: string, scope?: {contentId: string, label: string}}}
 */
export function normalizeTerms(raw) {
  if (!isPlainObject(raw)) throw new ApprovalError('TERMS_INVALID', 'terms must be a mapping');
  const unknown = Object.keys(raw).filter((key) => !TERM_FIELDS.includes(key));
  if (unknown.length) throw new ApprovalError('TERMS_INVALID', `terms has unknown keys: ${unknown.join(', ')}`);
  const hasMinutes = raw.minutes != null;
  const hasUntil = raw.until != null;
  if (hasMinutes === hasUntil) throw new ApprovalError('TERMS_INVALID', 'terms need exactly one of minutes and until');
  const terms = {};
  if (hasMinutes) {
    if (!Number.isInteger(raw.minutes) || raw.minutes < 1 || raw.minutes > MAX_MINUTES) {
      throw new ApprovalError('TERMS_INVALID', `terms.minutes must be a whole number 1-${MAX_MINUTES}`);
    }
    terms.minutes = raw.minutes;
  } else {
    if (typeof raw.until !== 'string' || (raw.until !== UNTIL_END_OF_DAY && !(ISO_WITH_OFFSET.test(raw.until) && Number.isFinite(Date.parse(raw.until))))) {
      throw new ApprovalError('TERMS_INVALID', `terms.until must be ${UNTIL_END_OF_DAY} or an ISO time with its offset`);
    }
    terms.until = raw.until;
  }
  if (raw.scope != null) {
    const scope = raw.scope;
    if (!isPlainObject(scope) || Object.keys(scope).some((key) => !['contentId', 'label'].includes(key))
      || typeof scope.contentId !== 'string' || !CONTENT_ID.test(scope.contentId)
      || typeof scope.label !== 'string' || !CONTENT_ID.test(scope.label)) {
      throw new ApprovalError('TERMS_INVALID', 'terms.scope must be {contentId, label}');
    }
    terms.scope = { contentId: scope.contentId, label: scope.label };
  }
  return terms;
}

/** True when two normalized terms say the same thing. */
export function sameTerms(left, right) {
  if (!left || !right) return false;
  return left.minutes === right.minutes && left.until === right.until
    && (left.scope?.contentId ?? null) === (right.scope?.contentId ?? null)
    && (left.scope?.label ?? null) === (right.scope?.label ?? null);
}

/** The next local midnight after nowMs in the zone, as epoch milliseconds (DST-aware). */
export function endOfLocalDay(nowMs, timezone) {
  if (!moment.tz.zone(timezone)) throw new ApprovalError('TIMEZONE_INVALID', `unknown time zone ${timezone}`);
  return moment.tz(nowMs, timezone).startOf('day').add(1, 'day').valueOf();
}

/** The local day (YYYY-MM-DD) an instant falls on. */
export function localDay(nowMs, timezone) {
  if (!moment.tz.zone(timezone)) throw new ApprovalError('TIMEZONE_INVALID', `unknown time zone ${timezone}`);
  return moment.tz(nowMs, timezone).format('YYYY-MM-DD');
}

/**
 * When the grant these terms describe ends, as epoch milliseconds. A time that is
 * not after now is refused (TERMS_NOT_ALLOWED).
 * @param {{minutes?: number, until?: string}} terms - normalized
 * @param {{nowMs: number, timezone: string}} at
 */
export function validUntilOf(terms, { nowMs, timezone }) {
  let until;
  if (terms.minutes != null) until = nowMs + terms.minutes * 60_000;
  else if (terms.until === UNTIL_END_OF_DAY) until = endOfLocalDay(nowMs, timezone);
  else until = Date.parse(terms.until);
  if (!Number.isFinite(until) || until <= nowMs) throw new ApprovalError('TERMS_NOT_ALLOWED', 'the terms end before now');
  return until;
}

/**
 * Whether terms an approver chose by hand (the terms sheet) fit the type's
 * conditions: every field used is offered in `custom`, minutes within min..max,
 * and scope only the item the request named. Throws TERMS_NOT_ALLOWED.
 * @param {{minutes?: number, until?: string, scope?: Object}} terms - normalized
 * @param {{custom: string[], minutes: {min: number, max: number}|null}} conditions
 * @param {{contentId: string, label: string}|null} item - the request's item
 */
export function assertCustomTermsAllowed(terms, conditions, item) {
  const used = TERM_FIELDS.filter((field) => terms[field] != null);
  const notOffered = used.filter((field) => !conditions.custom.includes(field));
  if (notOffered.length) throw new ApprovalError('TERMS_NOT_ALLOWED', `terms offer no ${notOffered.join(', ')}`);
  if (terms.minutes != null && conditions.minutes
    && (terms.minutes < conditions.minutes.min || terms.minutes > conditions.minutes.max)) {
    throw new ApprovalError('TERMS_NOT_ALLOWED', `minutes must be ${conditions.minutes.min}-${conditions.minutes.max}`);
  }
  if (terms.scope && (!item || terms.scope.contentId !== item.contentId)) {
    throw new ApprovalError('TERMS_NOT_ALLOWED', 'scope must be the item the request named');
  }
}
