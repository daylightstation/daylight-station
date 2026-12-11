/**
 * The collection an item's settings are remembered against (spec: "collection").
 * Stable, provider-neutral ids only; a title is never a key.
 *
 * Order: the household list it was played from, an episode's show, a track's album,
 * the parent (a course's season or folder), then the item itself.
 */
import { episodeContextOf } from '#shared/contracts/media/episodeContext.mjs';

const str = (v) => (typeof v === 'string' && v.trim() ? v.trim() : null);

function sourceOf(item) {
  if (str(item?.source)) return item.source.trim();
  const id = str(item?.id);
  return id && id.includes(':') ? id.slice(0, id.indexOf(':')) : null;
}

function qualify(source, id) {
  const v = id == null ? null : String(id).trim();
  if (!v) return null;
  return v.includes(':') || !source ? v : `${source}:${v}`;
}

/**
 * @param {{id?: string, source?: string, metadata?: object}} item
 * @param {{listId?: string|null}} [options]
 * @returns {string|null}
 */
export function collectionKeyOf(item, { listId = null } = {}) {
  if (str(listId)) return `list:${listId.trim()}`;
  const { showId } = episodeContextOf(item);
  if (showId) return showId;
  const md = item?.metadata ?? {};
  const source = sourceOf(item);
  return qualify(source, md.albumId) ?? qualify(source, md.parentId) ?? str(item?.id) ?? null;
}
