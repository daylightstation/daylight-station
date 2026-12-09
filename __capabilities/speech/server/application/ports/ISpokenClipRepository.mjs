/**
 * ISpokenClipRepository — clips already made, kept for reuse.
 *
 * The repository owns how a clip is identified (source, voice, style and
 * text); callers pass the line, the profile and the gateway's `sourceId`.
 * `find` answers null for a clip never kept and throws only when the store
 * itself is unreadable.
 *
 * @interface
 */
export class ISpokenClipRepository {
  /** @returns {Promise<{audio: Uint8Array, contentType: string}|null>} */
  async find(_sourceId, _line, _profile) { throw new Error('ISpokenClipRepository.find must be implemented'); }

  /** @returns {Promise<void>} */
  async save(_sourceId, _line, _profile, _clip) { throw new Error('ISpokenClipRepository.save must be implemented'); }
}

export default ISpokenClipRepository;
