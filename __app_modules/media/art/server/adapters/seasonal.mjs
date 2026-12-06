// seasonal.mjs — pure. A "shell" collection: instead of a query, a collection def
// may carry `seasonal:` rules that name which LEAF collection applies today, with
// a fallback outside every season. No IO; the caller supplies `now`.
//
//   seasonal:
//     timeZone: America/Los_Angeles
//     fallback: paintings
//     seasons:
//       - name: christmas
//         from: thanksgiving+1        # anchor[+N|-N days]; inclusive
//         to: epiphany                # inclusive; rolls into the next year if earlier
//         rules:                      # first match wins
//           - when: { weekdays: [sun] }
//             pick: christmas-sacred
//           - when: { dates: [12-24, 12-25, epiphany] }
//             pick: christmas-sacred
//           - rotate: [christmas-sacred, christmas-secular, winter]   # by day-of-season
//
// Anchors: `thanksgiving` (US, 4th Thu of Nov), `epiphany` (Jan 6), `christmas`
// (Dec 25), or a fixed `MM-DD`.

const DAY_MS = 86400000;
const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

// A calendar day as a UTC day number — timezone/DST free arithmetic.
const dayNum = (y, m, d) => Math.floor(Date.UTC(y, m - 1, d) / DAY_MS);

function thanksgiving(year) {
  const dow = new Date(Date.UTC(year, 10, 1)).getUTCDay();      // Nov 1 weekday
  const firstThu = 1 + ((4 - dow + 7) % 7);
  return dayNum(year, 11, firstThu + 21);
}

// "thanksgiving+1" | "epiphany" | "12-25" → day number in `year`.
export function anchorDay(spec, year) {
  const m = String(spec).trim().match(/^([a-z]+|\d{2}-\d{2})\s*([+-]\s*\d+)?$/i);
  if (!m) throw new Error(`seasonal: bad anchor "${spec}"`);
  const [, name, off] = m;
  const offset = off ? Number(off.replace(/\s+/g, '')) : 0;
  let base;
  const key = name.toLowerCase();
  if (key === 'thanksgiving') base = thanksgiving(year);
  else if (key === 'epiphany') base = dayNum(year, 1, 6);
  else if (key === 'christmas') base = dayNum(year, 12, 25);
  else if (/^\d{2}-\d{2}$/.test(name)) base = dayNum(year, Number(name.slice(0, 2)), Number(name.slice(3)));
  else throw new Error(`seasonal: unknown anchor "${spec}"`);
  return base + offset;
}

// Local calendar date (and weekday) of `now` in `timeZone`.
export function localDay(now, timeZone) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'short',
  }).formatToParts(now);
  const get = (t) => parts.find((p) => p.type === t)?.value;
  const year = Number(get('year'));
  return {
    year, num: dayNum(year, Number(get('month')), Number(get('day'))),
    weekday: String(get('weekday')).toLowerCase().slice(0, 3),
  };
}

// The season containing `today`, as { season, start } — or null. A season that
// begins in year Y may end in Y+1 (Thanksgiving → Epiphany), so check both.
function activeSeason(seasons, today) {
  for (const season of seasons) {
    for (const startYear of [today.year, today.year - 1]) {
      const start = anchorDay(season.from, startYear);
      let end = anchorDay(season.to, startYear);
      if (end < start) end = anchorDay(season.to, startYear + 1);
      if (today.num >= start && today.num <= end) return { season, start, startYear };
    }
  }
  return null;
}

function ruleMatches(when = {}, today, startYear) {
  if (Array.isArray(when.weekdays)
    && !when.weekdays.map((w) => String(w).toLowerCase().slice(0, 3)).includes(today.weekday)) return false;
  if (Array.isArray(when.dates)) {
    // Dates are year-less: test against the season's start year and the next one.
    const hit = when.dates.some((d) => [startYear, startYear + 1].some((y) => anchorDay(d, y) === today.num));
    if (!hit) return false;
  }
  return true;
}

// The leaf collection key for `now`, or the shell's fallback.
export function resolveSeasonal(shell, now = new Date()) {
  const today = localDay(now, shell.timeZone || 'UTC');
  const hit = activeSeason(shell.seasons || [], today);
  if (hit) {
    for (const rule of hit.season.rules || []) {
      if (!ruleMatches(rule.when, today, hit.startYear)) continue;
      if (rule.pick) return rule.pick;
      if (Array.isArray(rule.rotate) && rule.rotate.length) {
        return rule.rotate[(today.num - hit.start) % rule.rotate.length];
      }
    }
  }
  return shell.fallback;
}

export { WEEKDAYS };
export default { resolveSeasonal, anchorDay, localDay };
