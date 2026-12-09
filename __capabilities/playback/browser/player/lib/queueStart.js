// Where a fetched /api/v1/queue answer starts.
//
// An ordered work (a book, a talk series, a course heard as audio) is answered
// in its own order with `startIndex`: the part to play first, at its
// resumePosition. A show or a music list carries no startIndex; its order
// already starts at the next item. See __docs/reference/media/queue.md.

/**
 * @param {{startIndex?: number}|null|undefined} response - the queue answer
 * @param {number} length - how many items the caller kept from it
 * @returns {number} the index to start at; 0 when the answer names none or one out of range
 */
export function queueStartIndex(response, length) {
  const at = response?.startIndex;
  return Number.isInteger(at) && at > 0 && at < length ? at : 0;
}

export default queueStartIndex;

/**
 * The query of a /api/v1/queue request for a screen load: `shuffle`, and
 * `startItem` (the item a hand-off was on) as the route's `start`, so the list
 * starts at that item, in order, instead of at its own first item.
 * @param {{shuffle?: boolean, startItem?: string|null}} opts
 * @returns {string} '' or '?…'
 */
export function queueRequestQuery({ shuffle = false, startItem = null } = {}) {
  const q = new URLSearchParams();
  if (shuffle) q.set('shuffle', 'true');
  if (typeof startItem === 'string' && startItem.trim()) q.set('start', startItem.trim());
  const s = q.toString();
  return s ? `?${s}` : '';
}
