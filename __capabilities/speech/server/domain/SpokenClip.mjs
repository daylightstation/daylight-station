/**
 * SpokenClip — the audio for one line, and whether it was already kept.
 * `audio` is the encoded bytes; `contentType` their media type.
 */
export class SpokenClip {
  #audio; #contentType; #fromCache;

  constructor({ audio, contentType, fromCache = false }) {
    if (!audio || typeof audio.length !== 'number' || audio.length === 0) throw new TypeError('SpokenClip needs audio bytes');
    if (typeof contentType !== 'string' || !contentType) throw new TypeError('SpokenClip needs a content type');
    this.#audio = audio;
    this.#contentType = contentType;
    this.#fromCache = Boolean(fromCache);
    Object.freeze(this);
  }

  get audio() { return this.#audio; }
  get contentType() { return this.#contentType; }
  get fromCache() { return this.#fromCache; }
  get byteLength() { return this.#audio.length; }
}

export default SpokenClip;
