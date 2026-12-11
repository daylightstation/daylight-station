import { releaseRequestOf } from './streamRequestOf.mjs';

/**
 * Application operation: a player left an item, so its stream session is released
 * (spec S4). The source ends the stream when it can; the release is recorded either
 * way, so a late fetch for the session is answered "gone" (410) instead of reaching
 * the provider. Idempotent: a session already recorded is not released twice.
 */
export class ReleaseStreamSession {
  #gateway;
  #store;
  #logger;

  /**
   * @param {object} deps
   * @param {{ release: Function }} deps.gateway - IPlaybackStreamGateway
   * @param {import('./ports/IReleasedStreamSessions.mjs').IReleasedStreamSessions} deps.store
   */
  constructor({ gateway, store, logger = console } = {}) {
    if (typeof gateway?.release !== 'function') throw new Error('ReleaseStreamSession requires gateway.release');
    if (typeof store?.record !== 'function' || typeof store?.isReleased !== 'function') {
      throw new Error('ReleaseStreamSession requires store');
    }
    this.#gateway = gateway;
    this.#store = store;
    this.#logger = logger;
  }

  /** A malformed request throws ValidationError before any source is asked. */
  async execute(raw) {
    const request = releaseRequestOf(raw);
    const { streamSessionId, contentId = null } = request;
    if (this.#store.isReleased(streamSessionId)) {
      return { streamSessionId, released: true, alreadyReleased: true };
    }
    let providerKeys = [];
    let sourceReleased = false;
    try {
      const answer = await this.#gateway.release(request);
      providerKeys = Array.isArray(answer?.providerKeys) ? answer.providerKeys : [];
      sourceReleased = answer?.released === true;
    } catch (error) {
      this.#logger.warn?.('playback.stream.release-failed', { streamSessionId, contentId, error: error.message });
    }
    this.#store.record(streamSessionId, { providerKeys });
    this.#logger.info?.('playback.stream.released', { streamSessionId, contentId, sourceReleased, providerKeys });
    return { streamSessionId, released: true, alreadyReleased: false };
  }
}

export default ReleaseStreamSession;
