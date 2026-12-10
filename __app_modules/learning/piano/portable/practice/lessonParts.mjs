/**
 * lessonParts — a long lesson may be split across days (owner, 2026-12-10).
 *
 * A lesson longer than `videos.split.over_minutes` is cut into the fewest equal
 * parts that keep each at or under that length: 17 minutes at 12 is two parts of
 * 8.5, 32 minutes is three of about 10.7. A part counts as watched at the
 * completion threshold of its own span (90 % of part 1 of 2 is the 45 % mark).
 * Every part but the last earns a day's credit on its own; the last part is the
 * whole lesson's ordinary credit. Pure: the kiosk and the server share it, so the
 * halfway screen and the credit can never disagree about where a part ends.
 *
 * Positions are percent of the whole lesson (0–100).
 *
 * @module learning/piano/portable/practice/lessonParts
 */

/**
 * @param {number} durationSec
 * @param {number|null|undefined} overMinutes
 * @returns {{count:number, parts:Array<{startPct:number, endPct:number}>}}
 */
export function lessonParts(durationSec, overMinutes) {
  const limit = Number(overMinutes);
  const dur = Number(durationSec);
  if (!(limit > 0) || !(dur > 0) || dur <= limit * 60) return { count: 1, parts: [{ startPct: 0, endPct: 100 }] };
  const count = Math.ceil(dur / (limit * 60));
  const parts = [];
  for (let i = 0; i < count; i += 1) parts.push({ startPct: (100 * i) / count, endPct: (100 * (i + 1)) / count });
  return { count, parts };
}

/** The position (percent of the lesson) at which this part counts as watched. */
export function partCreditPercent(part, thresholdPercent) {
  const t = Number(thresholdPercent);
  const share = Number.isFinite(t) ? Math.min(100, Math.max(0, t)) / 100 : 0.9;
  return part.startPct + (part.endPct - part.startPct) * share;
}

/** Index of the part containing `percent` (a boundary belongs to the part it starts). */
export function partIndexAt(parts, percent) {
  const p = Number(percent) || 0;
  for (let i = parts.length - 1; i >= 0; i -= 1) if (p >= parts[i].startPct) return i;
  return 0;
}

/**
 * Parts (not the last) whose mark `furthestPercent` has passed and that are not in
 * `credited` (indexes already credited).
 */
export function newlyCreditedParts(split, furthestPercent, thresholdPercent, credited = []) {
  const out = [];
  const done = new Set(credited);
  const f = Number(furthestPercent) || 0;
  for (let i = 0; i < split.count - 1; i += 1) {
    if (done.has(i)) continue;
    if (f >= partCreditPercent(split.parts[i], thresholdPercent)) out.push(i);
  }
  return out;
}
