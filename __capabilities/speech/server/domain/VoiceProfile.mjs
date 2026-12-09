/**
 * VoiceProfile — which voice speaks, and how.
 *
 * Both fields are opaque handles from household config: the domain never
 * interprets them. Only the provider adapter knows what a voice name means.
 */
export class VoiceProfile {
  #voice; #style;

  constructor({ voice = null, style = null } = {}) {
    this.#voice = typeof voice === 'string' && voice.trim() ? voice.trim() : null;
    this.#style = typeof style === 'string' && style.trim() ? style.trim() : null;
    Object.freeze(this);
  }

  get voice() { return this.#voice; }
  get style() { return this.#style; }
}

export default VoiceProfile;
