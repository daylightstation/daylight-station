/**
 * A TV episode's place: its show and season (C2 of the session snapshot).
 *
 * `showId` and `seasonId` are content ids qualified with the episode's own
 * source (`plex:59493`, `plex:59494`), so any client can open or queue them;
 * `showTitle` and `seasonTitle` beside them. Only an episode has them: a song's
 * album and artist are a parent and grandparent too, and are never a show.
 *
 * Used where an item leaves the server (a /queue item, a /play answer) and where
 * a screen reports what it plays (`currentItem` of the session snapshot).
 */

const isStr = (value) => typeof value === 'string' && value.length > 0;
const idText = (value) => (typeof value === 'number' && Number.isFinite(value) ? String(value) : (isStr(value) ? value : null));

export const EPISODE_CONTEXT_FIELDS = Object.freeze(['showId', 'seasonId', 'showTitle', 'seasonTitle']);

/** `plex:59493` from source `plex` and `59493`; an id already qualified is kept. */
function qualify(source, id) {
  const raw = idText(id);
  if (!raw) return null;
  if (/^[a-z][\w-]*:/i.test(raw)) return raw;
  return isStr(source) ? `${source}:${raw}` : null;
}

/**
 * The show/season of a catalog item (its `metadata`: Plex `type: 'episode'`,
 * `grandparentId`, `parentId`, `grandparentTitle`, `parentTitle`).
 * @param {{source?: string, id?: string, metadata?: object}} item
 * @returns {{showId?: string, seasonId?: string, showTitle?: string, seasonTitle?: string}} empty for a non-episode
 */
export function episodeContextOf(item) {
  const md = item?.metadata;
  if (!md || typeof md !== 'object') return {};
  const episode = md.type === 'episode' || md.grandparentType === 'show';
  if (!episode) return {};
  const source = isStr(item.source) ? item.source : (isStr(item.id) && item.id.includes(':') ? item.id.slice(0, item.id.indexOf(':')) : null);
  const out = {};
  const showId = qualify(source, md.grandparentId);
  const seasonId = qualify(source, md.parentId);
  if (showId) out.showId = showId;
  if (seasonId) out.seasonId = seasonId;
  if (isStr(md.grandparentTitle)) out.showTitle = md.grandparentTitle;
  if (isStr(md.parentTitle)) out.seasonTitle = md.parentTitle;
  return out;
}

/**
 * The episode context already presented on an item (a queue item or /play
 * answer), first object that has a `showId` or `seasonId` wins as a whole.
 * @param {...object} sources
 * @returns {{showId?: string, seasonId?: string, showTitle?: string, seasonTitle?: string}}
 */
export function presentedEpisodeContext(...sources) {
  for (const src of sources) {
    if (!src || typeof src !== 'object') continue;
    if (!isStr(src.showId) && !isStr(src.seasonId)) continue;
    const out = {};
    for (const key of EPISODE_CONTEXT_FIELDS) if (isStr(src[key])) out[key] = src[key];
    return out;
  }
  return {};
}

/** Shape errors of the optional episode fields on a PlayableItem. */
export function episodeContextShapeErrors(obj, label = 'PlayableItem') {
  const errors = [];
  for (const key of EPISODE_CONTEXT_FIELDS) {
    if (obj?.[key] !== undefined && !isStr(obj[key])) errors.push(`${label}.${key}: must be a non-empty string`);
  }
  for (const key of ['showId', 'seasonId']) {
    if (isStr(obj?.[key]) && !/^[a-z][\w-]*:.+/i.test(obj[key])) errors.push(`${label}.${key}: must be a source-qualified content id`);
  }
  return errors;
}
