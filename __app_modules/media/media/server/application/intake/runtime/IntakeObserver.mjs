/**
 * IntakeObserver - long-running poller for phones streaming to a hub.
 *
 * Started at container boot. Every `intervalMs` (default 1000) it reads
 * IAudioIntakeGateway.listSources(), folds each source's observation into the
 * IntakeSessionRegistry, and publishes every session event worth showing:
 *
 *   { topic: 'intake:session', type: 'intake.session.<kind>', data }
 *     kind: started | progressed | changed | ended
 *     data: the session snapshot, or { sourceId } for ended
 *
 * Published types:
 *   intake.session.started | progressed | changed  — data = full snapshot
 *     ({ sourceId, sourceName, transport, track, positionMs, sampledAt })
 *   intake.session.ended                            — data = { sourceId }
 *
 * A source that is disconnected, has no observation, or is no longer listed
 * ends its session. A malformed observation for one source logs
 * `intake.observe.invalid` and the other sources carry on. A publish that
 * throws logs `intake.publish.failed` and the remaining events still go out.
 * After `endAfterFailures` (default 3) consecutive gateway failures every
 * session is ended (once per outage): a hub that cannot be read cannot vouch
 * that the phone is still playing.
 *
 * Loop semantics (mirrors HubStatusBroadcaster):
 *   - SERIAL — ticks never overlap; tick()/refresh() during one in flight
 *     share it.
 *   - SUBTRACT elapsed from interval.
 *   - On gateway failure: one `intake.observe.failed` warning per failure
 *     streak, then quiet probes with exponential backoff capped at
 *     `maxBackoffMs` (default 15000):
 *       backoffMs = min(maxBackoff, interval * 2 ** min(failures, 4))
 *   - On the first success after a streak: `intake.observe.recovered`, and
 *     the cadence returns to `intervalMs`.
 *   - Never throws out of the loop: an unexpected error logs
 *     `intake.observe.loop_error` and the loop carries on after a backoff
 *     wait. Only when that wait itself fails does the loop stop
 *     (`intake.observe.loop_stopped`); start() can then restart it.
 *
 * Lifecycle: start() is idempotent; stop() awaits the in-flight iteration
 * (up to one wait). Each start() runs a new generation; a loop from an older
 * generation exits when it wakes, so stop() then start() never leaves two
 * loops polling.
 *
 * refresh(): false without polling while stopped. While a tick is in flight
 * it chains one follow-up tick (shared by every refresh made meanwhile), so
 * the answer reflects the state after the caller's command.
 */

import { ValidationError } from '#domains/core/errors/index.mjs';

const TOPIC = 'intake:session';

export class IntakeObserver {
  /** @type {import('../ports/IAudioIntakeGateway.mjs').IAudioIntakeGateway} */ #gateway;
  /** @type {import('../IntakeSessionRegistry.mjs').IntakeSessionRegistry} */ #registry;
  /** @type {{ publish: Function }} */ #eventPublisher;
  /** @type {{ wait: (ms:number)=>Promise<void> }} */ #scheduler;
  /** @type {() => number} */ #clock;
  /** @type {number} */ #intervalMs;
  /** @type {number} */ #maxBackoffMs;
  /** @type {number} */ #endAfterFailures;
  /** @type {object} */ #logger;

  #running = false;
  #generation = 0;
  #loopPromise = null;
  /** @type {Promise<boolean>|null} */ #ticking = null;
  /** @type {Promise<boolean>|null} */ #followUp = null;
  #consecutiveFailures = 0;
  /** Sources whose last observation was malformed (warn once per streak). */
  #invalid = new Set();

  /**
   * @param {{
   *   gateway: import('../ports/IAudioIntakeGateway.mjs').IAudioIntakeGateway,
   *   registry: import('../IntakeSessionRegistry.mjs').IntakeSessionRegistry,
   *   eventPublisher: { publish: Function },
   *   scheduler: { wait: (ms:number)=>Promise<void> },
   *   clock?: () => number,
   *   intervalMs?: number,
   *   maxBackoffMs?: number,
   *   endAfterFailures?: number,
   *   logger?: object
   * }} deps
   */
  constructor({
    gateway,
    registry,
    eventPublisher,
    scheduler,
    clock = () => Date.now(),
    intervalMs = 1000,
    maxBackoffMs = 15000,
    endAfterFailures = 3,
    logger,
  } = {}) {
    if (!gateway) throw new Error('IntakeObserver: gateway required');
    if (!registry) throw new Error('IntakeObserver: registry required');
    if (!eventPublisher || typeof eventPublisher.publish !== 'function') {
      throw new Error('IntakeObserver: eventPublisher with publish() required');
    }
    if (!scheduler || typeof scheduler.wait !== 'function') {
      throw new Error('IntakeObserver: scheduler required');
    }
    this.#gateway = gateway;
    this.#registry = registry;
    this.#eventPublisher = eventPublisher;
    this.#scheduler = scheduler;
    this.#clock = clock;
    this.#intervalMs = intervalMs;
    this.#maxBackoffMs = maxBackoffMs;
    this.#endAfterFailures = endAfterFailures;
    this.#logger = logger || console;
  }

  /** Start the loop. Idempotent — no-op if already running. */
  start() {
    if (this.#running) return;
    this.#running = true;
    const generation = ++this.#generation;
    this.#loopPromise = this.#run(generation);
  }

  /** Stop the loop. Awaits the in-flight iteration. */
  async stop() {
    this.#running = false;
    const loop = this.#loopPromise;
    if (loop) {
      await loop;
      if (this.#loopPromise === loop) this.#loopPromise = null;
    }
  }

  /**
   * Read the sources once and publish what changed. A call while a tick is in
   * flight shares it. Never throws; false when the gateway read failed.
   * @returns {Promise<boolean>}
   */
  tick() {
    if (this.#ticking) return this.#ticking;
    this.#ticking = this.#observe().finally(() => { this.#ticking = null; });
    return this.#ticking;
  }

  /**
   * Tick now, outside the cadence — after a command, so screens settle on
   * the phone's new state at once. False without polling while stopped.
   * A tick already in flight may have read the phone before the command, so
   * one follow-up tick is chained after it and shared by every refresh made
   * meanwhile.
   * @returns {Promise<boolean>}
   */
  refresh() {
    if (!this.#running) return Promise.resolve(false);
    if (!this.#ticking) return this.tick();
    if (!this.#followUp) {
      this.#followUp = this.#ticking.then(() => {
        this.#followUp = null;
        return this.tick();
      });
    }
    return this.#followUp;
  }

  async #observe() {
    try {
      const sources = await this.#gateway.listSources();
      const now = this.#clock();
      const listed = new Set();
      for (const source of sources) {
        listed.add(source.id);
        this.#publish(this.#fold(source), source.id, now);
      }
      for (const session of this.#registry.list()) {
        if (!listed.has(session.sourceId)) {
          this.#publish(this.#registry.end(session.sourceId), session.sourceId, now);
        }
      }
      for (const id of this.#invalid) if (!listed.has(id)) this.#invalid.delete(id);
      if (this.#consecutiveFailures > 0) {
        this.#logger.info?.('intake.observe.recovered', {
          consecutiveFailures: this.#consecutiveFailures,
          sourceCount: sources.length,
        });
      }
      this.#consecutiveFailures = 0;
      return true;
    } catch (err) {
      this.#consecutiveFailures += 1;
      const nextProbeMs = this.#delay();
      if (this.#consecutiveFailures === 1) {
        this.#logger.warn?.('intake.observe.failed', { error: err?.message, nextProbeMs });
      } else {
        this.#logger.debug?.('intake.observe.recovery_probe_failed', {
          consecutiveFailures: this.#consecutiveFailures,
          error: err?.message,
          nextProbeMs,
        });
      }
      if (this.#consecutiveFailures === this.#endAfterFailures) this.#endAll();
      return false;
    }
  }

  /** One source → registry result; a malformed observation is skipped. */
  #fold(source) {
    if (!source.connected || !source.observation) {
      this.#invalid.delete(source.id);
      return this.#registry.end(source.id);
    }
    try {
      const result = this.#registry.apply(source.id, source.name, source.observation);
      this.#invalid.delete(source.id);
      return result;
    } catch (err) {
      if (!(err instanceof ValidationError)) throw err;
      const level = this.#invalid.has(source.id) ? 'debug' : 'warn';
      this.#invalid.add(source.id);
      this.#logger[level]?.('intake.observe.invalid', {
        sourceId: source.id, field: err.field, error: err.message,
      });
      return { kind: 'unchanged', session: null };
    }
  }

  /** The hub has been unreachable too long: end every session. */
  #endAll() {
    const now = this.#clock();
    const sessions = this.#registry.list();
    if (sessions.length > 0) {
      this.#logger.info?.('intake.observe.sessions_ended_on_outage', {
        consecutiveFailures: this.#consecutiveFailures, sessionCount: sessions.length,
      });
    }
    for (const session of sessions) {
      this.#publish(this.#registry.end(session.sourceId), session.sourceId, now);
    }
  }

  /** Publish one registry result; a failed publish is logged, never thrown. */
  #publish({ kind, session }, sourceId, now) {
    if (kind === 'unchanged') return;
    const type = `intake.session.${kind}`;
    try {
      this.#eventPublisher.publish({
        topic: TOPIC,
        type,
        data: session ? session.toSnapshot(now) : { sourceId },
      });
    } catch (err) {
      this.#logger.warn?.('intake.publish.failed', { type, sourceId, error: err?.message });
    }
  }

  /** @returns {number} ms until the next tick, before subtracting elapsed */
  #delay() {
    return this.#consecutiveFailures === 0
      ? this.#intervalMs
      : Math.min(this.#maxBackoffMs, this.#intervalMs * 2 ** Math.min(this.#consecutiveFailures, 4));
  }

  /** @param {number} generation this loop's start() generation */
  async #run(generation) {
    const current = () => this.#running && generation === this.#generation;
    try {
      while (current()) {
        try {
          const startedAt = this.#clock();
          await this.tick();
          if (!current()) break;
          const elapsed = this.#clock() - startedAt;
          await this.#scheduler.wait(Math.max(0, this.#delay() - elapsed));
        } catch (err) {
          const backoffMs = Math.min(this.#maxBackoffMs, this.#intervalMs * 2);
          this.#logger.warn?.('intake.observe.loop_error', { error: err?.message, nextTickMs: backoffMs });
          if (!current()) break;
          try {
            await this.#scheduler.wait(backoffMs);
          } catch (waitErr) {
            // No working timer: stop instead of spinning. start() can restart.
            this.#logger.error?.('intake.observe.loop_stopped', { error: waitErr?.message });
            break;
          }
        }
      }
    } finally {
      if (generation === this.#generation) this.#running = false;
    }
  }
}

export default IntakeObserver;
