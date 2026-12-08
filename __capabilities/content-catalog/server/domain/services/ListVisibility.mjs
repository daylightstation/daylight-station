// ListVisibility.mjs — decides whether a list item is shown right now, from its
// optional `show_when: { days, season }` rule. Fails open: anything unknown or
// malformed keeps the item visible and reports through ctx.warn. Never throws.
import { normalizeListDays } from './ListPlaybackPolicy.mjs';
import { localDay, activeSeason, NAMED_SEASONS } from '#shared/calendar/seasonCalendar.mjs';

// Same day vocabulary as ListPlaybackPolicy (Sunday, M, T, W, Th, F, Saturday),
// plus full/short names, mapped to localDay().weekday keys.
const DAY_KEYS = Object.freeze({
  sunday: 'sun', sun: 'sun',
  m: 'mon', monday: 'mon', mon: 'mon',
  t: 'tue', tuesday: 'tue', tue: 'tue',
  w: 'wed', wednesday: 'wed', wed: 'wed',
  th: 'thu', thursday: 'thu', thu: 'thu',
  f: 'fri', friday: 'fri', fri: 'fri',
  saturday: 'sat', sat: 'sat',
});

export function isShownNow(item, ctx = {}) {
  const warn = (event, data) => { try { ctx.warn?.(event, data); } catch { /* ignore */ } };
  try {
    const rule = item?.show_when;
    if (rule === undefined || rule === null) return true;
    if (typeof rule !== 'object' || Array.isArray(rule)) {
      warn('list.show_when.invalid', { show_when: rule });
      return true;
    }
    // The caller gives the time: a domain rule reads no clock. Without one, fail open.
    if (!(ctx.now instanceof Date)) {
      warn('list.show_when.no-clock', {});
      return true;
    }
    const today = localDay(ctx.now, ctx.timeZone);

    if (rule.days !== undefined && rule.days !== null) {
      const raw = rule.days;
      const valid = typeof raw === 'string' || (Array.isArray(raw) && raw.every((d) => typeof d === 'string'));
      const keys = valid ? normalizeListDays(raw).map((d) => DAY_KEYS[String(d).trim().toLowerCase()]) : [];
      if (!valid || !keys.length || keys.some((k) => !k)) {
        warn('list.show_when.invalid', { days: raw });
      } else if (!keys.includes(today.weekday)) {
        return false;
      }
    }

    if (rule.season !== undefined && rule.season !== null) {
      const def = typeof rule.season === 'string' && Object.hasOwn(NAMED_SEASONS, rule.season.toLowerCase())
        ? NAMED_SEASONS[rule.season.toLowerCase()]
        : undefined;
      if (!def) warn('list.show_when.unknown_season', { season: rule.season });
      else if (!activeSeason([def], today)) return false;
    }
    return true;
  } catch (err) {
    warn('list.show_when.invalid', { error: err?.message });
    return true;
  }
}
