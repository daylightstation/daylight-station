/**
 * The context a queued play carries when its queue is a household list (a
 * menu, program, watchlist or saved query): it was queued from that list.
 * Written by the queue route, which is the one place that knows; the Player
 * forwards `item.playContext` on every progress report, so the play ledger
 * records it. Carry on reads it to offer the list rather than the item
 * (media app, continuePolicy.mjs). A plain media container (a show, a season)
 * gets none: resuming its episode is right.
 *
 * Shape: the media app's playContext.mjs.
 *
 * @module playback/domain/queuedPlayContext
 */

const LIST_KINDS = new Set(['menu', 'program', 'programme', 'watchlist', 'query', 'list']);

/**
 * @param {string|null|undefined} containerId - the queue's container (`query:x`, `menu:x`, `list:menu:x`)
 * @returns {{kind: string, id: string, name: null}|null}
 */
export function listLaunchOf(containerId) {
  if (typeof containerId !== 'string') return null;
  const parts = containerId.split(':');
  if (parts.length < 2) return null;
  // The list provider's own ids may carry the kind after its source (`list:menu:fhe`).
  const [kind, ...rest] = parts[0] === 'list' && parts.length > 2 && LIST_KINDS.has(parts[1]) ? parts.slice(1) : parts;
  const local = rest.join(':');
  if (!LIST_KINDS.has(kind) || !local) return null;
  return { kind, id: `${kind}:${local}`, name: null };
}

/**
 * @param {Object} item - a queue item
 * @param {ReturnType<typeof listLaunchOf>} launch
 * @returns {Object} the item, with a playContext when it had none and the queue is a list
 */
export function withQueuedPlayContext(item, launch) {
  if (!launch || !item || typeof item !== 'object') return item;
  const own = item.playContext;
  if (own && typeof own === 'object' && !Array.isArray(own)) return item;
  return { ...item, playContext: { initiation: 'queue', launchedFrom: { ...launch } } };
}
