/**
 * GetSpokenClip — the audio for a line, made once and kept.
 *
 * A kept clip is answered as it is. Otherwise the gateway makes it, it is
 * kept, and it is answered. Keeping is best-effort: a store that cannot be
 * written still answers the clip it just made (and warns), because a screen
 * waiting to talk to a child outranks the cache.
 *
 * Two requests for the same line at once share one synthesis: a screen that
 * asks twice (a re-render, a double tap) must not pay twice.
 *
 * A gateway failure is `SpeechUnavailableError`, answered quickly so the
 * screen can show its words without a voice.
 *
 * SPEND IS BOUNDED. Kept clips are free; only NEW lines cost. At most
 * `maxNewClipsPerHour` new lines are made in any rolling hour (a screen in a
 * loop, or a page asking for every line it can think of, stops there), and
 * after a provider failure no new line is attempted for `failureBackoffMs`,
 * so an outage is not hammered by every screen. Both answer
 * `SpeechUnavailableError` at once; kept clips are still served.
 */
import { SpokenLine } from '../../domain/SpokenLine.mjs';
import { SpokenClip } from '../../domain/SpokenClip.mjs';
import { SpeechUnavailableError } from '../../domain/errors.mjs';

const errText = (err) => (err && err.message) ? err.message : String(err);

export class GetSpokenClip {
  #gateway; #repository; #profile; #logger; #now; #maxNewPerHour; #backoffMs;
  /** epoch ms of each new line made in the last hour */
  #made = [];
  #blockedUntil = 0;
  /** line text -> Promise<SpokenClip> while a synthesis is running */
  #inFlight = new Map();

  /**
   * @param {object} deps
   * @param {import('../ports/ISpeechSynthesisGateway.mjs').ISpeechSynthesisGateway} deps.gateway
   * @param {import('../ports/ISpokenClipRepository.mjs').ISpokenClipRepository} deps.repository
   * @param {import('../../domain/VoiceProfile.mjs').VoiceProfile} deps.profile the household voice
   * @param {object} [deps.logger]
   * @param {() => number} [deps.now] epoch ms
   * @param {number} [deps.maxNewClipsPerHour] new lines made per rolling hour (default 120)
   * @param {number} [deps.failureBackoffMs] no new line after a provider failure for this long (default 30s)
   */
  constructor({
    gateway, repository, profile, logger = console, now = () => Date.now(),
    maxNewClipsPerHour = 120, failureBackoffMs = 30_000,
  } = {}) {
    if (!gateway || typeof gateway.synthesize !== 'function') throw new Error('GetSpokenClip requires a gateway');
    if (!repository || typeof repository.find !== 'function' || typeof repository.save !== 'function') throw new Error('GetSpokenClip requires a repository');
    if (!profile) throw new Error('GetSpokenClip requires a voice profile');
    this.#gateway = gateway;
    this.#repository = repository;
    this.#profile = profile;
    this.#logger = logger;
    this.#now = now;
    this.#maxNewPerHour = maxNewClipsPerHour;
    this.#backoffMs = failureBackoffMs;
  }

  /**
   * @param {{text: string}} input
   * @returns {Promise<SpokenClip>}
   * @throws {import('../../domain/errors.mjs').InvalidSpokenLineError} a line that cannot be spoken
   * @throws {SpeechUnavailableError} the voice cannot be produced now
   */
  async execute({ text } = {}) {
    const line = SpokenLine.from(text);
    const started = this.#now();
    const sourceId = this.#gateway.sourceId;

    let kept = null;
    try {
      kept = await this.#repository.find(sourceId, line, this.#profile);
    } catch (err) {
      this.#log('warn', 'speech.clip.store-unreadable', { chars: line.length, error: errText(err) });
    }
    if (kept) {
      const clip = new SpokenClip({ ...kept, fromCache: true });
      this.#log('info', 'speech.clip.served', { chars: line.length, fromCache: true, bytes: clip.byteLength, ms: this.#now() - started });
      return clip;
    }

    const running = this.#inFlight.get(line.text);
    if (running) return running;
    const made = this.#make(sourceId, line, started);
    this.#inFlight.set(line.text, made);
    try {
      return await made;
    } finally {
      this.#inFlight.delete(line.text);
    }
  }

  async #make(sourceId, line, started) {
    const now = this.#now();
    if (now < this.#blockedUntil) {
      this.#log('debug', 'speech.clip.backing-off', { chars: line.length, retryInMs: this.#blockedUntil - now });
      throw new SpeechUnavailableError('The voice is unavailable right now');
    }
    this.#made = this.#made.filter((at) => now - at < 3_600_000);
    if (this.#made.length >= this.#maxNewPerHour) {
      this.#log('warn', 'speech.clip.over-budget', { chars: line.length, madeLastHour: this.#made.length, limit: this.#maxNewPerHour });
      throw new SpeechUnavailableError('Too many new lines this hour');
    }
    this.#made.push(now);

    let produced;
    try {
      produced = await this.#gateway.synthesize(line, this.#profile);
    } catch (err) {
      this.#blockedUntil = this.#now() + this.#backoffMs;
      this.#log('warn', 'speech.clip.failed', { chars: line.length, source: sourceId, error: errText(err), ms: this.#now() - started, backoffMs: this.#backoffMs });
      throw new SpeechUnavailableError('The voice is unavailable right now', { cause: err });
    }
    const clip = new SpokenClip({ audio: produced.audio, contentType: produced.contentType, fromCache: false });
    try {
      await this.#repository.save(sourceId, line, this.#profile, { audio: clip.audio, contentType: clip.contentType });
    } catch (err) {
      this.#log('warn', 'speech.clip.save-failed', { chars: line.length, error: errText(err) });
    }
    this.#log('info', 'speech.clip.served', { chars: line.length, fromCache: false, bytes: clip.byteLength, source: sourceId, ms: this.#now() - started });
    return clip;
  }

  #log(level, event, data) {
    try { this.#logger?.[level]?.(event, data); } catch { /* logging never breaks a clip */ }
  }
}

export default GetSpokenClip;
