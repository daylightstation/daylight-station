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

  /** Which bill a line goes on; budgets are kept per account. */
  get account() { throw new Error('ISpeechSynthesisGateway.account must be implemented'); }

  /**
   * What making this line is expected to cost, in US dollars (an estimate
   * from the provider's published rate).
   * @returns {number}
   */
  estimateCostUsd(_line) { throw new Error('ISpeechSynthesisGateway.estimateCostUsd must be implemented'); }
}

export default ISpeechSynthesisGateway;
