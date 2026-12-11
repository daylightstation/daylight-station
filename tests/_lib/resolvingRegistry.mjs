/**
 * A test registry that resolves `source:localId` the way ContentSourceRegistry.resolve
 * does, over a plain `get(source)` lookup (a Map or `{ get }`).
 */
export function resolvingRegistry(registry) {
  return {
    get: (source) => registry.get(source),
    resolve: (contentId) => {
      const colon = contentId.indexOf(':');
      const adapter = colon > 0 ? registry.get(contentId.slice(0, colon)) : null;
      return adapter ? { adapter, localId: contentId.slice(colon + 1) } : null;
    },
  };
}
