/**
 * FileSpokenClipRepository — kept clips as mp3 files under one root.
 *
 * A clip is identified by sha256 of (source, voice, style, text), so a new
 * voice or provider never answers with an old one's audio. Files are
 * `<root>/<first two hex>/<hash>.mp3`, written atomically. Through FileIO
 * only. A missing file is a miss; an unreadable one throws (the use case
 * treats that as a miss and warns).
 */
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileExists, readBinaryFromPathAsync, writeBinaryAtomic } from '#system/utils/FileIO.mjs';
import { ISpokenClipRepository } from '../application/ports/ISpokenClipRepository.mjs';

const KEPT_TYPE = 'audio/mpeg';

export class FileSpokenClipRepository extends ISpokenClipRepository {
  #root;

  /** @param {{root: string}} deps absolute directory for kept clips */
  constructor({ root } = {}) {
    super();
    if (typeof root !== 'string' || !path.isAbsolute(root)) throw new Error('FileSpokenClipRepository requires an absolute root');
    this.#root = path.resolve(root);
  }

  /** @returns {string} the hex key for one clip */
  static keyFor(sourceId, line, profile) {
    return createHash('sha256')
      .update(JSON.stringify([sourceId ?? null, profile?.voice ?? null, profile?.style ?? null, line.text]))
      .digest('hex');
  }

  #pathFor(sourceId, line, profile) {
    const key = FileSpokenClipRepository.keyFor(sourceId, line, profile);
    return path.join(this.#root, key.slice(0, 2), `${key}.mp3`);
  }

  async find(sourceId, line, profile) {
    const file = this.#pathFor(sourceId, line, profile);
    if (!fileExists(file)) return null;
    const audio = await readBinaryFromPathAsync(file);
    return audio.length ? { audio, contentType: KEPT_TYPE } : null;
  }

  async save(sourceId, line, profile, clip) {
    if (clip?.contentType !== KEPT_TYPE) throw new Error(`Only ${KEPT_TYPE} clips are kept`);
    writeBinaryAtomic(this.#pathFor(sourceId, line, profile), clip.audio);
  }
}

export default FileSpokenClipRepository;
