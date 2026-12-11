import { IPlaybackStreamGateway } from "../../../../__capabilities/content-catalog/server/application/proxy/ports/IPlaybackStreamGateway.mjs";

/**
 * The neutral stream request routed to the item's own source (spec S1). A source mints a
 * stream through its optional `mintStream(localId, request)` hook; a source without one
 * cannot stream on request (`unsupported`). Provider words stay in the source adapters.
 */
export class SourcePlaybackStreamGateway extends IPlaybackStreamGateway {
  #registry;
  #logger;

  /**
   * @param {object} deps
   * @param {{ resolve: (contentId: string) => ({ adapter: object, localId: string }|null) }} deps.registry
   */
  constructor({ registry, logger = console } = {}) {
    super();
    if (!registry || typeof registry.resolve !== 'function') {
      throw new Error('SourcePlaybackStreamGateway requires registry.resolve');
    }
    this.#registry = registry;
    this.#logger = logger;
  }

  async mint(request) {
    const { contentId, quality, startSec = 0, session = null, streamSessionId = null } = request;
    const resolved = this.#registry.resolve(contentId);
    const adapter = resolved?.adapter;
    if (typeof adapter?.mintStream !== 'function') {
      this.#logger.info?.('playback.stream.mint-unsupported', { contentId, quality, hasSource: Boolean(adapter) });
      return { kind: 'unsupported' };
    }
    const { contentId: _contentId, ...forSource } = request;
    const result = await adapter.mintStream(resolved.localId, forSource);
    if (result?.kind !== 'found') {
      this.#logger.warn?.('playback.stream.mint-failed', {
        contentId, quality, startSec, session, streamSessionId, kind: result?.kind ?? null, reason: result?.reason ?? null,
      });
      return result?.kind ? result : { kind: 'not_found', reason: 'no-answer' };
    }
    this.#logger.sampled?.('playback.stream.mint', {
      contentId, quality, startSec, session, streamSessionId: result.streamSessionId ?? null,
      deliveredQuality: result.deliveredQuality ?? null,
      // The identity the source's own server log carries, so the line joins both ways.
      ...(typeof adapter.resolveClientIdentifier === 'function' ? { clientIdentifier: adapter.resolveClientIdentifier(session) } : {}),
      ...(request.caps ? { caps: request.caps } : {}),
      ...(request.tracks ? { tracks: request.tracks } : {}),
    }, { maxPerMinute: 20 });
    return result;
  }

  /**
   * Ends a stream session at its item's source through the optional
   * `releaseStream(streamSessionId)` hook. No content id, or a source without the hook,
   * releases nothing here (the session is still recorded by the caller).
   */
  async release({ streamSessionId, contentId = null } = {}) {
    const adapter = contentId ? this.#registry.resolve(contentId)?.adapter : null;
    if (typeof adapter?.releaseStream !== 'function') return { released: false, providerKeys: [] };
    const answer = await adapter.releaseStream(streamSessionId);
    return {
      released: answer?.released === true,
      providerKeys: Array.isArray(answer?.providerKeys) ? answer.providerKeys : [],
    };
  }
}

export default SourcePlaybackStreamGateway;
