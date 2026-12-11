/**
 * An episode's place in its series, provider-neutral (spec S6, "Series line").
 *
 * `{ title?, season?: { number, title?, of? }, episode: { number, of? } }`:
 * the series' name, the season (its number, its own name when it has one, and
 * how many seasons the series has), and the episode's number with how many the
 * season holds. A content adapter fills `metadata.series` from its provider's
 * fields; this module is the shape every answer passes on. A player formats the
 * line ("Episode 2 of 31 · <season>") from it.
 */

const isStr = (value) => typeof value === 'string' && value.trim().length > 0;
const isInt = (value, min) => typeof value === 'number' && Number.isInteger(value) && value >= min;

function countOf(of, number) {
  return isInt(of, 1) && of >= number ? of : null;
}

/**
 * The series block of a catalog item (its `metadata.series`), normalized; null
 * when the item has no episode number to show.
 * @param {{metadata?: {series?: object}}} item
 * @returns {{title?: string, season?: {number: number, title?: string, of?: number}, episode: {number: number, of?: number}}|null}
 */
export function seriesOf(item) {
  const raw = item?.metadata?.series;
  if (!raw || typeof raw !== 'object') return null;
  const ep = raw.episode;
  if (!ep || !isInt(ep.number, 1)) return null;
  const out = {};
  if (isStr(raw.title)) out.title = raw.title.trim();
  const s = raw.season;
  if (s && isInt(s.number, 0)) {
    const season = { number: s.number };
    if (isStr(s.title)) season.title = s.title.trim();
    const seasons = countOf(s.of, Math.max(1, s.number));
    if (seasons) season.of = seasons;
    out.season = season;
  }
  const episode = { number: ep.number };
  const episodes = countOf(ep.of, ep.number);
  if (episodes) episode.of = episodes;
  out.episode = episode;
  return out;
}

/** Shape errors of the optional `series` on a PlayableItem (absent: undefined or null). */
export function seriesShapeErrors(obj, label = 'PlayableItem') {
  if (obj?.series == null) return [];
  const s = obj.series;
  if (!s || typeof s !== 'object' || !isInt(s.episode?.number, 1)) {
    return [`${label}.series.episode.number: required positive integer`];
  }
  return [];
}
