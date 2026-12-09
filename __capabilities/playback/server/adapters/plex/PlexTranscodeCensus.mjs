/**
 * PlexTranscodeCensus — how many video encodes the Plex server is running.
 *
 * Read-only. `GET /transcode/sessions` lists every transcode session the
 * server holds, whoever started it (this app's mints, other Plex clients),
 * each with its `videoDecision`: `transcode` is a picture being re-encoded,
 * `copy` a stream copy that costs the encoder nothing. A session marked
 * `complete` has finished producing and is only waiting to be collected.
 *
 * Used by capacity admission (domain/playback/decideAdmission.mjs) through
 * ConversionLoadProbe; nothing above this file knows Plex's wire format.
 */
export class PlexTranscodeCensus {
  #host;
  #token;
  #httpClient;
  #timeoutMs;

  /**
   * @param {{host: string, token?: string}} config
   * @param {{httpClient: {get: Function}, timeoutMs?: number}} deps
   */
  constructor({ host, token } = {}, { httpClient, timeoutMs = 1_000 } = {}) {
    if (!host) throw new Error('PlexTranscodeCensus requires host');
    if (!httpClient?.get) throw new Error('PlexTranscodeCensus requires an httpClient with get()');
    this.#host = String(host).replace(/\/$/, '');
    this.#token = token || '';
    this.#httpClient = httpClient;
    this.#timeoutMs = timeoutMs;
  }

  /** @returns {Promise<number>} running video encodes; throws when Plex cannot be read */
  async countActiveVideoEncodes() {
    const headers = { Accept: 'application/json' };
    if (this.#token) headers['X-Plex-Token'] = this.#token;
    const response = await this.#httpClient.get(`${this.#host}/transcode/sessions`, { headers, timeout: this.#timeoutMs });
    const container = response?.data?.MediaContainer;
    if (!container || typeof container !== 'object') throw new Error('transcode sessions: no MediaContainer');
    const sessions = Array.isArray(container.TranscodeSession) ? container.TranscodeSession : [];
    return sessions.filter((s) => s?.videoDecision === 'transcode' && s?.complete !== true).length;
  }
}

export default PlexTranscodeCensus;
