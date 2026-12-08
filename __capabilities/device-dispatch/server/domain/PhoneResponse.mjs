/**
 * PhoneResponse: what the phone shows after a sticker tap (a binding's `phone_response:`).
 * It rides the tap's HTTP answer and the phone renders it locally with its attention
 * levels, so no push round trip is needed.
 *
 *   attention    passive | heads-up | wake | full-screen   (default heads-up)
 *   title        1-80 characters                            (required)
 *   body         at most 200 characters                     (optional)
 *   vibration    a catalog pattern (none, tick, double, ...) (default none)
 *   timeoutSec   0-60: the card goes after this long; 0 leaves it to the phone (default 0)
 *
 * Shown on a lock screen, so it names the action, never what was played.
 *
 * @module device-dispatch/domain/PhoneResponse
 */
import { ValidationError } from '#domains/core/errors/ValidationError.mjs';
import { ATTENTION_LEVELS, VIBRATIONS } from '#domains/notification/value-objects/NotificationAttention.mjs';

const KEYS = Object.freeze(['attention', 'title', 'body', 'vibration', 'timeoutSec']);
export const MAX_TITLE = 80;
export const MAX_BODY = 200;
export const MAX_TIMEOUT_SEC = 60;

const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const invalid = (where, message) => new ValidationError(`${where}: ${message}`, { code: 'INVALID_PHONE_RESPONSE', field: where });

/**
 * @param {unknown} raw
 * @param {string} [where]
 * @returns {Readonly<{attention: string, title: string, body?: string, vibration: string, timeoutSec: number}>}
 * @throws {ValidationError} INVALID_PHONE_RESPONSE
 */
export function parsePhoneResponse(raw, where = 'phone_response') {
  if (!isPlainObject(raw)) throw invalid(where, 'phone_response must be a map');
  const unknown = Object.keys(raw).filter((k) => !KEYS.includes(k));
  if (unknown.length) throw invalid(where, `phone_response has unknown field ${unknown.join(', ')} (known: ${KEYS.join(', ')})`);
  const attention = raw.attention ?? 'heads-up';
  if (!ATTENTION_LEVELS.includes(attention)) throw invalid(where, `phone_response.attention must be one of ${ATTENTION_LEVELS.join(', ')}`);
  const title = typeof raw.title === 'string' ? raw.title.trim() : '';
  if (!title || title.length > MAX_TITLE) throw invalid(where, `phone_response.title must be 1-${MAX_TITLE} characters`);
  const vibration = raw.vibration ?? 'none';
  if (!VIBRATIONS.includes(vibration)) throw invalid(where, `phone_response.vibration must be one of ${VIBRATIONS.join(', ')}`);
  const timeoutSec = raw.timeoutSec ?? 0;
  if (!Number.isInteger(timeoutSec) || timeoutSec < 0 || timeoutSec > MAX_TIMEOUT_SEC) {
    throw invalid(where, `phone_response.timeoutSec must be a whole number 0-${MAX_TIMEOUT_SEC}`);
  }
  const out = { attention, title, vibration, timeoutSec };
  if (raw.body !== undefined && raw.body !== null) {
    if (typeof raw.body !== 'string' || raw.body.length > MAX_BODY) throw invalid(where, `phone_response.body must be at most ${MAX_BODY} characters`);
    if (raw.body.trim()) out.body = raw.body.trim();
  }
  return Object.freeze(out);
}

/** A response built in code (an unknown sticker, a refusal): heads-up, a short card. */
export function phoneNotice(title, { attention = 'heads-up', body = null, vibration = 'none', timeoutSec = 4 } = {}) {
  const clipped = String(title || '').trim().slice(0, MAX_TITLE) || 'Sticker';
  const out = { attention, title: clipped, vibration, timeoutSec };
  if (body) out.body = String(body).slice(0, MAX_BODY);
  return Object.freeze(out);
}

export default parsePhoneResponse;
