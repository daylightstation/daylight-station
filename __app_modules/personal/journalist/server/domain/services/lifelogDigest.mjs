/**
 * A short, deterministic digest of named things from yesterday's source summaries.
 * Used when model prose cannot be sent: it names what happened instead of counting it.
 * Every part is optional; unknown or malformed text yields nothing rather than a guess.
 */
const MAX_LINES = 4;
const MAX_LENGTH = 90;

const items = text => String(text ?? '').split('\n').map(line => line.match(/^\s*-\s+(.+)$/)?.[1]?.trim()).filter(Boolean);
const clip = text => text.length > MAX_LENGTH ? text.slice(0, MAX_LENGTH - 1).trimEnd() + '…' : text;
const splitTime = line => {
  const match = line.match(/^(\d{1,2}:\d{2}\s*(?:[AaPp][Mm])?(?:\s*-\s*\d{1,2}:\d{2}\s*(?:[AaPp][Mm])?)?)-?:\s+(.+)$/);
  return match ? { time: match[1].replace(/\s*-\s*$/, '').trim(), rest: match[2].trim() } : { time: null, rest: line };
};

const READERS = {
  calendar: text => items(text).map(line => {
    const allDay = line.match(/^all day:\s+(.+)$/i);
    const { time, rest } = allDay ? { time: null, rest: allDay[1] } : splitTime(line);
    // "Title (1.0h) at <place> [Calendar]": keep the title; the duration and place follow it.
    const title = rest.replace(/\s*\[[^\]]*\]\s*$/, '').split(/\s+\(\d+(?:\.\d+)?h\)/)[0].trim();
    return title ? '📅 ' + clip(title) + (time ? `, ${time.split(/\s*-\s*/)[0]}` : '') : null;
  }),
  strava: text => items(text).map(line => {
    const { rest } = splitTime(line);
    const match = rest.match(/^(.+?)\s*\(([^)]+)\)\s*-\s*(\d+)\s*minutes?/);
    return match ? `🏃 ${clip(match[1].trim())}, ${match[3]} min` : null;
  }),
  checkins: text => items(text).map(line => {
    const { rest } = splitTime(line);
    const place = rest.split(/\s+\(/)[0].trim();
    return place ? '📍 ' + clip(place) : null;
  })
};

export function lifelogDigest(summaries = []) {
  const lines = [];
  for (const source of ['calendar', 'strava', 'checkins']) {
    for (const row of Array.isArray(summaries) ? summaries : []) {
      if (row?.source !== source) continue;
      for (const line of READERS[source](row.text)) if (line && !lines.includes(line)) lines.push(line);
    }
  }
  return lines.slice(0, MAX_LINES).join('\n');
}
