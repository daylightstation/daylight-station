// dayLabels.js — the days of the week as the agenda admin shows them,
// made from the one weekday list (no day is spelled out here).
import { WEEKDAYS } from '../../portable/occurrences.mjs';

const capital = (day) => day[0].toUpperCase() + day.slice(1);

/** The meeting-day select's options: { value, label } per day. */
export const DAY_OPTIONS = WEEKDAYS.map((day) => ({ value: day, label: capital(day) }));

/** A weekly meeting day as a badge reads it: plural, capitalised. */
export function dayLabel(day) {
  return WEEKDAYS.includes(day) ? `${capital(day)}s` : 'Weekly';
}
