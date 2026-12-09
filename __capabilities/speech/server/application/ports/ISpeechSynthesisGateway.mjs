/**
 * ISpeechSynthesisGateway — turns a line into audio, in a given voice.
 *
 * Implemented by a provider adapter. It throws when the provider cannot
 * answer; the use case decides what that means.
 *
 * @interface
 */
export class ISpeechSynthesisGateway {
  /**
   * @param {import('../../domain/SpokenLine.mjs').SpokenLine} _line
   * @param {import('../../domain/VoiceProfile.mjs').VoiceProfile} _profile
   * @returns {Promise<{audio: Uint8Array, contentType: string}>}
   */
  async synthesize(_line, _profile) { throw new Error('ISpeechSynthesisGateway.synthesize must be implemented'); }

  /** A stable name for this voice source, part of what identifies a kept clip. */
  get sourceId() { throw new Error('ISpeechSynthesisGateway.sourceId must be implemented'); }
}

export default ISpeechSynthesisGateway;
