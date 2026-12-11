/**
 * IPlaybackPreferenceRepository - Port for a person's remembered playback settings.
 *
 * Shape:
 *   { collections: { [collectionKey]: { [intentId]: { playbackRate?, quality?, autoAdjust? } } },
 *     classDefaults: { [contentClass]: { playbackRate?, quality?, autoAdjust? } } }
 */
export class IPlaybackPreferenceRepository {
  /**
   * @param {string} personId - household username
   * @returns {Promise<object|null>} the preference document, or null when none is stored
   */
  async findPreferences(personId) {
    throw new Error('IPlaybackPreferenceRepository.findPreferences must be implemented');
  }

  /**
   * @param {string} personId - household username
   * @param {object} preferences - the whole preference document
   * @returns {Promise<void>}
   */
  async savePreferences(personId, preferences) {
    throw new Error('IPlaybackPreferenceRepository.savePreferences must be implemented');
  }
}

export default IPlaybackPreferenceRepository;
