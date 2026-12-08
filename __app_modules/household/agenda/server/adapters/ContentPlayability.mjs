/**
 * Whether a content id still resolves, asked of the content catalog's source
 * registry: { state, sourceId }.
 *
 *   playable  the source found the item
 *   missing   the source answered that it has no such item (code not_found or status 404,
 *             or null from a source that declares `reportsMissing`)
 *   unknown   no source claims the id, the source gave no answer, or it could not be reached
 *
 * Only `missing` is a finding; an unreachable source is never reported as unplayable.
 */
function isNotFound(error) {
  return error?.code === 'not_found' || error?.status === 404 || error?.statusCode === 404;
}

export function createContentPlayability({ registry }) {
  return {
    async canPlay(contentId, { signal } = {}) {
      const resolved = typeof registry?.resolve === 'function' ? registry.resolve(contentId) : null;
      const adapter = resolved?.adapter;
      const sourceId = adapter?.source ?? null;
      if (!adapter || typeof adapter.getItem !== 'function') {
        return { state: 'unknown', sourceId };
      }
      const reportsMissing = adapter.reportsMissing === true;
      const options = { ...(reportsMissing ? { strict: true } : {}), ...(signal ? { signal } : {}) };
      try {
        const item = await adapter.getItem(resolved.localId, Object.keys(options).length ? options : undefined);
        if (item) {
          return { state: 'playable', sourceId };
        }
        return { state: reportsMissing ? 'missing' : 'unknown', sourceId };
      } catch (error) {
        return { state: isNotFound(error) ? 'missing' : 'unknown', sourceId };
      }
    },
  };
}
