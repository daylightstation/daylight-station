/**
 * Ordered works: a container that is meant to be heard in its own order.
 *
 * A book (or a course, a talk series, a poem collection, a scripture book) plays
 * part 1, part 2, part 3. The queue's watch-aware order (unwatched first, then
 * watched by recency) is right for a TV season or a music list and wrong for a
 * book: it plays heard parts again after the last one and moves a part with a play
 * count out of its place. For an ordered work the queue keeps the container's
 * order and names where to start instead (see QueueService.resolveQueue).
 *
 * Which kinds play in order is the media kinds' `inOrder` rule (mediaKinds.mjs
 * IN_ORDER_KINDS: course, book, talks, poems, scripture). An item's kind comes from
 * a `kind:<kind>` label, a kind its source declares (`metadata.mediaKind`, or the
 * older `metadata.libraryKind`), then the household media config's
 * `play_on_demand.library_kinds` (a library named by its title or Plex section id;
 * the older values stay valid: `books` is book). A library the config does not
 * name is music.
 *
 * @module content-catalog/domain/utils/orderedWork
 */
import {
  libraryKindsMap, kindFromLabels, declaredKind, configuredLibraryKind, isInOrderKind,
} from '../media/mediaKinds.mjs';

/**
 * `library_kinds` config → Map of lower-cased library key (title or section id) → kind.
 * Values off the kinds list and malformed config are ignored; `books` reads as book.
 * @param {Object|null|undefined} config
 * @returns {Map<string,string>}
 */
export function libraryKindMap(config) {
  return libraryKindsMap(config);
}

/**
 * The kind an item plays as for ordering, or null when the item names no library
 * and declares nothing. A label, then a declared kind, then the configured library;
 * a named library the config does not list is music.
 * @param {{metadata?: Object}} item
 * @param {Map<string,string>} kinds
 * @returns {string|null}
 */
export function libraryKindOf(item, kinds) {
  const meta = item?.metadata ?? {};
  const own = kindFromLabels(meta.labels) ?? declaredKind(meta);
  if (own) return own;
  const sectionId = meta.librarySectionID != null && meta.librarySectionID !== '' ? String(meta.librarySectionID) : null;
  const title = typeof meta.librarySectionTitle === 'string' && meta.librarySectionTitle.trim() ? meta.librarySectionTitle : null;
  if (!sectionId && !title) return null;
  return configuredLibraryKind(meta, kinds) || 'music';
}

/**
 * True when a resolved container is an ordered work: at least one item has an
 * in-order kind and every item with a kind does. A playlist mixing a book with
 * songs is not one (it keeps the music order). With no config only items that
 * declare or are labelled can make one: an undeclared library is music.
 * @param {Array<object>} items
 * @param {Map<string,string>} kinds
 * @returns {boolean}
 */
export function isOrderedWork(items, kinds) {
  if (!Array.isArray(items) || items.length === 0) return false;
  const kindMap = kinds ?? new Map();
  let ordered = 0;
  for (const item of items) {
    const kind = libraryKindOf(item, kindMap);
    if (kind == null) continue;
    if (!isInOrderKind(kind)) return false;
    ordered += 1;
  }
  return ordered > 0;
}

export default { libraryKindMap, libraryKindOf, isOrderedWork };
