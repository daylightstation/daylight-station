import { streamRequestOf } from './streamRequestOf.mjs';

/** Application operation: mint a stream for the neutral request (spec S1). */
export class MintPlaybackStream {
  #gateway;

  constructor({ gateway } = {}) {
    if (!gateway || typeof gateway.mint !== 'function') {
      throw new Error('MintPlaybackStream requires gateway');
    }
    this.#gateway = gateway;
  }

  /** A malformed request throws ValidationError before any source is asked. */
  async execute(raw) {
    return this.#gateway.mint(streamRequestOf(raw));
  }
}

export default MintPlaybackStream;
