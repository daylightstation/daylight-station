import { IReleasedStreamSessions } from "../../../../__capabilities/content-catalog/server/application/proxy/ports/IReleasedStreamSessions.mjs";

const RETENTION_MS = 10 * 60_000;
const MAX_KEYS = 500;

/**
 * Released stream sessions in memory (spec S4). A late fetch for a released session
 * arrives within seconds of the release, so ten minutes is ample; a restart forgets them,
 * and a fetch for a forgotten one takes the ordinary path. Bounded; oldest fall off.
 */
export class InMemoryReleasedStreamSessions extends IReleasedStreamSessions {
  #released = new Map(); // key (lower case) -> released at (ms)
  #now;
  #retentionMs;
  #maxKeys;

  constructor({ now = () => Date.now(), retentionMs = RETENTION_MS, maxKeys = MAX_KEYS } = {}) {
    super();
    this.#now = now;
    this.#retentionMs = retentionMs;
    this.#maxKeys = maxKeys;
  }

  record(streamSessionId, { providerKeys = [], at = this.#now() } = {}) {
    for (const raw of [streamSessionId, ...providerKeys]) {
      const key = keyOf(raw);
      if (!key) continue;
      this.#released.delete(key);
      this.#released.set(key, at);
    }
    while (this.#released.size > this.#maxKeys) this.#released.delete(this.#released.keys().next().value);
  }

  isReleased(raw) {
    const key = keyOf(raw);
    if (!key) return false;
    const at = this.#released.get(key);
    if (at === undefined) return false;
    if (this.#now() - at < this.#retentionMs) return true;
    this.#released.delete(key);
    return false;
  }
}

function keyOf(raw) {
  return typeof raw === 'string' && raw !== '' ? raw.toLowerCase() : null;
}

export default InMemoryReleasedStreamSessions;
