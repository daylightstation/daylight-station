/** Local calendar arithmetic with explicit instants; never reads the clock. */
import moment from 'moment-timezone';
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const WEEKDAYS = ['sunday','monday','tuesday','wednesday','thursday','friday','saturday'];
export function isLocalDate(value) { return typeof value === 'string' && DAY.test(value) && moment.utc(value, 'YYYY-MM-DD', true).isValid(); }
export function addDays(day, count) { return isLocalDate(day) ? moment.utc(day, 'YYYY-MM-DD', true).add(count, 'days').format('YYYY-MM-DD') : null; }
export function daysBetween(from, to) { return isLocalDate(from) && isLocalDate(to) ? moment.utc(to, 'YYYY-MM-DD', true).diff(moment.utc(from, 'YYYY-MM-DD', true), 'days') : NaN; }
export function localDateFor(asOf, timezone) {
  if (!Number.isFinite(asOf) || !moment.tz.zone(timezone)) throw new TypeError('A finite instant and valid timezone are required');
  return moment.tz(asOf, timezone).format('YYYY-MM-DD');
}
export function resolveDueDate({ text, entryDate, timezone }) {
  if (!isLocalDate(entryDate) || !moment.tz.zone(timezone) || typeof text !== 'string') return null;
  // "by Friday", "before the end of the month": the prefix does not change the date.
  const value = text.trim().toLowerCase().replace(/^(on|by|before|until|for)\s+/, '').replace(/^the\s+/, '').replace(/^(this|next)\s+coming\s+/, '$1 ');
  if (isLocalDate(value)) return value;
  if (value === 'today' || value === 'tonight' || value === 'end of day' || value === 'end of the day') return entryDate;
  if (value === 'tomorrow') return addDays(entryDate, 1);
  const coarse = coarseDueDate(value, entryDate);
  if (coarse) return coarse;
  const weekday = WEEKDAYS.indexOf(value.replace(/^(next|this)\s+/, ''));
  if (weekday < 0) return null;
  const today = moment.utc(entryDate, 'YYYY-MM-DD', true).day();
  return addDays(entryDate, (weekday - today + 7) % 7 || 7);
}
const UNITS = { day: 'days', days: 'days', week: 'weeks', weeks: 'weeks', month: 'months', months: 'months', year: 'years', years: 'years' };
const MONTHS = ['january','february','march','april','may','june','july','august','september','october','november','december'];
const NUMBERS = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, couple: 2, few: 3 };
/** Coarse periods resolve to the start of the period named; "end of" phrases to its last day. */
function coarseDueDate(value, entryDate) {
  const day = moment.utc(entryDate, 'YYYY-MM-DD', true);
  const iso = m => m.format('YYYY-MM-DD');
  switch (value) {
    case 'next week': return iso(day.clone().isoWeekday(8));
    case 'this weekend': case 'the weekend': case 'weekend': return iso(day.day() === 6 || day.day() === 0 ? day.clone() : day.clone().day(6));
    case 'next weekend': return iso(day.day() === 0 ? day.clone().day(6) : day.clone().day(6).add(7, 'days'));
    case 'next month': return iso(day.clone().add(1, 'month').startOf('month'));
    case 'next year': return iso(day.clone().add(1, 'year').startOf('year'));
    case 'this week': case 'end of the week': case 'end of week': case 'end of this week': return iso(day.clone().isoWeekday(7));
    case 'this month': case 'end of the month': case 'end of month': case 'end of this month': return iso(day.clone().endOf('month'));
    case 'end of next month': return iso(day.clone().add(1, 'month').endOf('month'));
    case 'end of the year': case 'end of year': case 'end of this year': return iso(day.clone().endOf('year'));
  }
  // "in January", "January": the first of the next such month (this one if not yet begun).
  const month = MONTHS.indexOf(value.replace(/^(in|by|next)\s+/, ''));
  if (month >= 0) { const start = day.clone().month(month).startOf('month'); return iso(start.isAfter(day) ? start : start.add(1, 'year')); }
  const relative = value.match(/^in\s+(?:a\s+)?(\d+|a|an|one|two|three|four|five|six|couple|few)(?:\s+of)?\s+(days?|weeks?|months?|years?)$/);
  if (!relative) return null;
  const count = /^\d+$/.test(relative[1]) ? Number(relative[1]) : NUMBERS[relative[1]];
  return count > 0 && count <= 120 ? iso(day.clone().add(count, UNITS[relative[2]])) : null;
}
export function nextLocalTime({ asOf, timezone, hour, minute = 0, weekday = null }) {
  localDateFor(asOf, timezone);
  if (!Number.isInteger(hour) || hour < 0 || hour > 23 || !Number.isInteger(minute) || minute < 0 || minute > 59 || (weekday != null && (!Number.isInteger(weekday) || weekday < 0 || weekday > 6))) throw new TypeError('Invalid local schedule');
  const next = moment.tz(asOf, timezone).startOf('day').hour(hour).minute(minute);
  if (weekday != null) next.add((weekday - next.day() + 7) % 7, 'days');
  if (next.valueOf() <= asOf) next.add(weekday == null ? 1 : 7, 'days').hour(hour).minute(minute);
  return next.valueOf();
}
