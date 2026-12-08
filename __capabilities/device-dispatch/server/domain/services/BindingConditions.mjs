/**
 * BindingConditions: when a binding (an NFC sticker, one of its variants) applies.
 * Pure: the tap's context comes in as facts.
 *
 *   users          [user id, ...]        the tap's actor is one of them
 *   time           "HH:MM-HH:MM"         local wall-clock window, start inclusive, end
 *                                        exclusive; an end before the start runs overnight
 *                                        ("22:00-06:00"); "24:00" may end a window
 *   days           [sun, mon, ..., sat]  local day of the week
 *   target_state   playing | idle | off  (or a list) the binding's target device as the
 *                                        house last saw it: off is not reporting, playing
 *                                        is playing, loading or buffering, idle anything else
 *
 * Every key given must hold. A key the tap cannot answer (no actor for `users`, no known
 * state for `target_state`) does not hold. Unknown keys fail the parse, so a typo never
 * reads as "always".
 *
 * Context (`ctx`): { userId, minuteOfDay, weekday (0 = sunday), targetState: () => string|null }.
 * targetState is called only when a condition names it.
 *
 * @module device-dispatch/domain/services/BindingConditions
 */
import { ValidationError } from '#domains/core/errors/ValidationError.mjs';

export const DAYS = Object.freeze(['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']);
export const TARGET_STATES = Object.freeze(['playing', 'idle', 'off']);
const KEYS = Object.freeze(['users', 'time', 'days', 'target_state']);
const CLOCK = /^([01]\d|2[0-3]):([0-5]\d)$/;

const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

const invalid = (where, message) => new ValidationError(`${where}: ${message}`, { code: 'INVALID_WHEN', field: where });

const minutes = (text, { end = false } = {}) => {
  if (end && text === '24:00') return 24 * 60;
  const m = CLOCK.exec(text);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};

const asList = (value) => (Array.isArray(value) ? value : [value]);

/**
 * Validate a `when:` block into the frozen form `matches` reads.
 * @param {unknown} raw
 * @param {string} where - names the binding in an error ("tag 04a1…")
 * @returns {Readonly<{users?: string[], time?: {from: number, to: number}, days?: number[], targetStates?: string[]}>}
 * @throws {ValidationError} INVALID_WHEN
 */
export function parseWhen(raw, where = 'when') {
  if (!isPlainObject(raw)) throw invalid(where, 'when must be a map of conditions');
  const keys = Object.keys(raw);
  if (!keys.length) throw invalid(where, 'when has no conditions');
  const unknown = keys.filter((k) => !KEYS.includes(k));
  if (unknown.length) throw invalid(where, `when has unknown condition ${unknown.join(', ')} (known: ${KEYS.join(', ')})`);

  const out = {};
  if (raw.users !== undefined) {
    const users = asList(raw.users);
    if (!users.length || users.some((u) => typeof u !== 'string' || !u.trim())) {
      throw invalid(where, 'when.users must be a user id or a list of user ids');
    }
    out.users = Object.freeze(users.map((u) => u.trim()));
  }
  if (raw.time !== undefined) {
    const parts = typeof raw.time === 'string' ? raw.time.split('-').map((p) => p.trim()) : [];
    const from = parts.length === 2 ? minutes(parts[0]) : null;
    const to = parts.length === 2 ? minutes(parts[1], { end: true }) : null;
    if (from === null || to === null || from === to) {
      throw invalid(where, `when.time must be "HH:MM-HH:MM" with two different times (got ${JSON.stringify(raw.time)})`);
    }
    out.time = Object.freeze({ from, to });
  }
  if (raw.days !== undefined) {
    const days = asList(raw.days).map((d) => (typeof d === 'string' ? d.trim().toLowerCase().slice(0, 3) : d));
    if (!days.length || days.some((d) => !DAYS.includes(d))) {
      throw invalid(where, `when.days must name days of the week (${DAYS.join(', ')})`);
    }
    out.days = Object.freeze(days.map((d) => DAYS.indexOf(d)));
  }
  if (raw.target_state !== undefined) {
    const states = asList(raw.target_state);
    if (!states.length || states.some((s) => !TARGET_STATES.includes(s))) {
      throw invalid(where, `when.target_state must be ${TARGET_STATES.join(', ')} or a list of them`);
    }
    out.targetStates = Object.freeze([...states]);
  }
  return Object.freeze(out);
}

/** True when the minute of the day falls in the window (overnight when from > to). */
export function inWindow({ from, to }, minuteOfDay) {
  if (!Number.isInteger(minuteOfDay)) return false;
  return from < to
    ? minuteOfDay >= from && minuteOfDay < to
    : minuteOfDay >= from || minuteOfDay < to;
}

/**
 * Does the parsed condition hold for this tap? An absent condition always holds.
 * @param {ReturnType<typeof parseWhen>|null|undefined} when
 * @param {{userId?: string|null, minuteOfDay?: number, weekday?: number, targetState?: () => string|null}} ctx
 */
export function matches(when, ctx = {}) {
  if (!when) return true;
  if (when.users && !(typeof ctx.userId === 'string' && when.users.includes(ctx.userId))) return false;
  if (when.time && !inWindow(when.time, ctx.minuteOfDay)) return false;
  if (when.days && !when.days.includes(ctx.weekday)) return false;
  if (when.targetStates) {
    const state = typeof ctx.targetState === 'function' ? ctx.targetState() : null;
    if (!when.targetStates.includes(state)) return false;
  }
  return true;
}

/**
 * The local minute of the day and day of the week of an instant in a timezone. An
 * unknown or absent timezone reads as the process's own.
 * @param {number} nowMs
 * @param {string|null} [timezone]
 * @returns {{minuteOfDay: number, weekday: number}}
 */
export function localClock(nowMs, timezone = null) {
  let parts;
  try {
    parts = new Intl.DateTimeFormat('en-US', {
      timeZone: timezone || undefined, hourCycle: 'h23', hour: '2-digit', minute: '2-digit', weekday: 'short',
    }).formatToParts(new Date(nowMs));
  } catch {
    parts = new Intl.DateTimeFormat('en-US', { hourCycle: 'h23', hour: '2-digit', minute: '2-digit', weekday: 'short' })
      .formatToParts(new Date(nowMs));
  }
  const get = (type) => parts.find((p) => p.type === type)?.value;
  const hour = Number(get('hour')) % 24;
  return {
    minuteOfDay: hour * 60 + Number(get('minute')),
    weekday: DAYS.indexOf(String(get('weekday')).toLowerCase().slice(0, 3)),
  };
}

export default { parseWhen, matches, inWindow, localClock, DAYS, TARGET_STATES };
