import { streamRequestOf } from './streamRequestOf.mjs';

/** Application operation: mint a stream for the neutral request (spec S1). */
export class MintPlaybackStream {
  #gateway;
  #releasedSessions;

  /**
   * @param {object} deps
   * @param {{ mint: Function }} deps.gateway - IPlaybackStreamGateway
   * @param {{ isReleased: Function }} [deps.releasedSessions] - IReleasedStreamSessions (spec S4)
   */
  constructor({ gateway, releasedSessions = null } = {}) {
    if (!gateway || typeof gateway.mint !== 'function') {
      throw new Error('MintPlaybackStream requires gateway');
    }
    this.#gateway = gateway;
    this.#releasedSessions = releasedSessions;
  }

  /** A malformed request throws ValidationError before any source is asked. */
  async execute(raw) {
    const request = streamRequestOf(raw);
    // A released stream session is gone (spec S4): minting it again would start a
    // stream every fetch of which answers 410. The player asks with a fresh one.
    if (request.streamSessionId && this.#releasedSessions?.isReleased(request.streamSessionId)) {
      return { kind: 'released' };
    }
    return this.#gateway.mint(request);
  }
}

export default MintPlaybackStream;
