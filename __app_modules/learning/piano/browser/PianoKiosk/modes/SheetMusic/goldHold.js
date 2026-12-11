// goldHold.js — the coach rail's word while a certified unit replays its earlier practice.
//
// On the day a piece earns Silver its Gold steps wait for tomorrow (`projection.goldOpensOn`), so a certified
// unit opens on its earlier practice. The ladder's word then says that level is done and when Gold opens
// ("Bronze done · Gold tomorrow" on a passage, "Silver done · Gold tomorrow" on a join; owner, 2026-12-10),
// never the bare level word, which read as if that level were still to do. A replay the child chose reads
// the level "again".

const DAY_MS = 86400000;
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dayOf = (key) => { const at = Date.parse(`${key}T00:00:00Z`); return Number.isFinite(at) ? at : null; };

/** When Gold opens, from household day keys ('YYYY-MM-DD'). Without today's key, tomorrow (the hold is one night). */
export function goldOpensWords(opensOn, dayKey = null) {
  const opens = dayOf(opensOn);
  const today = dayKey ? dayOf(dayKey) : null;
  if (opens == null || today == null) return 'Gold tomorrow';
  const days = Math.round((opens - today) / DAY_MS);
  if (days <= 0) return 'Gold today';
  if (days === 1) return 'Gold tomorrow';
  const date = new Date(opens);
  if (days < 7) return `Gold on ${WEEKDAYS[date.getUTCDay()]}`;
  return `Gold on ${MONTHS[date.getUTCMonth()]} ${date.getUTCDate()}`;
}

/** The ladder word while `word` (the unit's first level: Bronze on a passage, Silver on a join) is replayed. */
export function replayLadderWord({ word, held = false, opensOn = null, dayKey = null }) {
  if (!held) return `${word} again`;
  return opensOn ? `${word} done · ${goldOpensWords(opensOn, dayKey)}` : `${word} done`;
}
