/**
 * IPlaybackContextPolicy - Port for household configuration of playback context:
 * intents, content classes, collection and library defaults, and quality ceilings.
 */
export class IPlaybackContextPolicy {
  /**
   * @param {string} intentId
   * @returns {{playbackRate?, quality?, autoAdjust?}|null} null for an unknown intent
   */
  intentDefaults(intentId) {
    throw new Error('IPlaybackContextPolicy.intentDefaults must be implemented');
  }

  /**
   * @param {{collectionKey: string|null, libraryId: string|null, mediaKind: string|null}} context
   * @returns {'spoken'|'screen'|'home-video'|'music'}
   */
  contentClassFor({ collectionKey, libraryId, mediaKind }) {
    throw new Error('IPlaybackContextPolicy.contentClassFor must be implemented');
  }

  /**
   * @param {string} collectionKey
   * @returns {{playbackRate?, quality?, autoAdjust?}|null}
   */
  collectionDefaults(collectionKey) {
    throw new Error('IPlaybackContextPolicy.collectionDefaults must be implemented');
  }

  /**
   * @param {string|null} libraryId - a progress namespace such as `plex/17_lectures`
   * @returns {{playbackRate?, quality?, autoAdjust?}|null}
   */
  libraryDefaults(libraryId) {
    throw new Error('IPlaybackContextPolicy.libraryDefaults must be implemented');
  }

  /**
   * @param {{deviceId: string|null, network: string|null}} context
   * @returns {string|null} a ladder id, or null for no ceiling
   */
  ceilingFor({ deviceId, network }) {
    throw new Error('IPlaybackContextPolicy.ceilingFor must be implemented');
  }
}

export default IPlaybackContextPolicy;
