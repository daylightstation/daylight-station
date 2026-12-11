import { IPlaybackStreamGateway } from "../../../../__capabilities/content-catalog/server/application/proxy/ports/IPlaybackStreamGateway.mjs";
import { normalizePlaybackQuality } from '#shared-contracts/media/playbackQuality.mjs';

/** Registry-backed playback URL gateway with existing mint telemetry. */
export class RegistryPlaybackStreamGateway extends IPlaybackStreamGateway {
  #registry;
  #logger;

  constructor({ registry, logger = console } = {}) {
    super();
    if (!registry || typeof registry.get !== 'function') {
      throw new Error('RegistryPlaybackStreamGateway requires registry');
    }
    this.#registry = registry;
    this.#logger = logger;
  }

  async mint({ contentId, startSec: startOffset = 0, session = null, tracks = null, caps = {} }) {
    const ratingKey = contentId.slice(contentId.indexOf(':') + 1);
    const quality = normalizePlaybackQuality(caps);
    const adapter = contentId.startsWith('plex:') ? this.#registry.get('plex') : null;
    if (!adapter) {
      this.#logger.warn?.('plex.stream.mint-skipped', {
        ratingKey, startOffset, session, reason: 'no-plex-adapter',
      });
      return { kind: 'unsupported' };
    }
    const result = await adapter.getMediaUrl(ratingKey, { startOffset, session, ...quality, ...(tracks ? { tracks } : {}) });
    if (!result?.url) {
      this.#logger.warn?.('plex.stream.mint-failed', {
        ratingKey, startOffset, session, reason: result?.reason ?? null,
      });
      return result?.reason === 'transient' ? { kind: 'transient', reason: 'transient' } : { kind: 'not_found', reason: result?.reason };
    }
    this.#logger.sampled?.('plex.stream.mint', {
      ratingKey,
      startOffset,
      session,
      ...quality,
      ...(tracks ? { tracks } : {}),
      plexClientIdentifier: typeof adapter.resolveClientIdentifier === 'function'
        ? adapter.resolveClientIdentifier(session)
        : null,
    }, { maxPerMinute: 20 });
    return { kind: 'found', url: result.url };
  }
}

export default RegistryPlaybackStreamGateway;
