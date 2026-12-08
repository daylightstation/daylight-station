/**
 * Whether a content id still resolves, through the content catalog's source
 * registry: true when its source finds the item, false when the source
 * answers that it has none, null when no source claims the id or the source
 * could not be asked (nothing is known).
 */
export function createContentPlayability({ registry }) {
  return {
    async canPlay(contentId) {
      const resolved = typeof registry?.resolve === 'function' ? registry.resolve(contentId) : null;
      const adapter = resolved?.adapter;
      if (!adapter || typeof adapter.getItem !== 'function') {
        return null;
      }
      try {
        const item = await adapter.getItem(resolved.localId);
        return Boolean(item);
      } catch {
        return null;
      }
    },
  };
}
