// The kiosk side of a split lesson (portable/practice/lessonParts.mjs is the rule
// the server credits by). Pure, for the player and its tests.
import { lessonParts, partCreditPercent } from '../../../../portable/practice/lessonParts.mjs';

/** Parts of this lesson; one part when it is short or no limit is set. */
export function splitFor(durationSec, overMinutes) {
  return lessonParts(durationSec, overMinutes);
}

/**
 * Where this sitting's good-faith state must be on the posts: the mark of the first
 * part (not the last) that has not counted yet and ends after where this sitting
 * started; else the lesson's own watch threshold. Fixed for the sitting, so the post
 * from the part's break, just past the part's end, still carries the state.
 */
export function goalPercent(split, sittingStartPercent, thresholdPercent, creditedIndexes = []) {
  const start = Number(sittingStartPercent) || 0;
  for (let i = 0; i < split.count - 1; i += 1) {
    if (creditedIndexes.includes(i) || split.parts[i].endPct <= start + 1) continue;
    return partCreditPercent(split.parts[i], thresholdPercent);
  }
  return thresholdPercent;
}

/**
 * The part whose end this sitting has just reached, as {part, of} (1-based), or
 * null. Only a part this sitting watched into (it started before the part's end),
 * that has not counted on an earlier day, and only once per sitting.
 */
export function partBreakDue(split, percent, { sittingStartPercent, shown = [], creditedIndexes = [] } = {}) {
  if (split.count < 2) return null;
  const p = Number(percent) || 0;
  for (let k = 0; k < split.count - 1; k += 1) {
    const end = split.parts[k].endPct;
    if (p < end || p >= end + 3) continue;
    if (shown.includes(k) || creditedIndexes.includes(k)) continue;
    if (!(Number(sittingStartPercent) < end - 1)) continue;
    return { index: k, part: k + 1, of: split.count };
  }
  return null;
}
