/**
 * ContentSequenceService
 *
 * The ordered-sequence capability: for any content id whose source can put
 * its children in order (a season, a playlist, a folder, a list), return the
 * ordered child content ids. Callers use it to walk "the next item".
 *
 * A source may offer `getSequence(localId) -> { ids, title }`. Otherwise a
 * source whose item is listable is read through its ordinary `getList`, in
 * the order the source returns. Anything else is refused with
 * `code: 'not_sequenceable'`. No source is named here.
 */

function notSequenceable() {
  return Object.assign(new Error("This can't be played in order"), { code: 'not_sequenceable' });
}

function listItems(list) {
  if (Array.isArray(list)) {
    return list;
  }
  if (Array.isArray(list?.items)) {
    return list.items;
  }
  return [];
}

function isListable(adapter, item) {
  if (typeof adapter.getCapabilities === 'function') {
    const capabilities = adapter.getCapabilities(item) || [];
    return capabilities.includes('listable');
  }
  return item?.itemType === 'container' || Array.isArray(item?.items);
}

export class ContentSequenceService {
  #registry;

  /**
   * @param {Object} deps
   * @param {Object} deps.registry - content source registry: resolve(contentId) -> { adapter, localId } | null
   */
  constructor({ registry }) {
    if (!registry) {
      throw new Error('ContentSequenceService requires a content source registry');
    }
    this.#registry = registry;
  }

  #resolve(contentId) {
    if (typeof contentId !== 'string' || typeof this.#registry.resolve !== 'function') {
      return null;
    }
    return this.#registry.resolve(contentId);
  }

  /**
   * @param {{ contentId: string, viewer?: string }} request
   * @returns {Promise<{ ids: string[], title: string|null }>}
   */
  async sequence({ contentId, viewer }) {
    const resolved = this.#resolve(contentId);
    if (!resolved?.adapter) {
      throw notSequenceable();
    }
    const { adapter, localId } = resolved;

    if (typeof adapter.getSequence === 'function') {
      const own = await adapter.getSequence(localId);
      if (own && Array.isArray(own.ids)) {
        return { ids: [...own.ids], title: own.title ?? null };
      }
      throw notSequenceable();
    }

    if (typeof adapter.getList !== 'function') {
      throw notSequenceable();
    }
    const item = typeof adapter.getItem === 'function' ? await adapter.getItem(localId) : null;
    if (!isListable(adapter, item)) {
      throw notSequenceable();
    }
    const list = adapter.acceptsListContext === true
      ? await adapter.getList(localId, { viewer })
      : await adapter.getList(localId);
    const ids = listItems(list)
      .map((child) => child?.id)
      .filter((id) => typeof id === 'string' && id.length > 0);
    const title = item?.title ?? list?.title ?? null;
    return { ids, title };
  }
}

export default ContentSequenceService;
