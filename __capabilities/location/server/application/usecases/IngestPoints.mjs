/**
 * IngestPoints: accept one batch of positions from a user's phone.
 *
 *   1. Validate the batch (domain IngestBatch). A bad point is rejected on its
 *      own; the rest go on.
 *   2. Look the batch up in the ledger. Already stored: answer duplicate, do nothing.
 *   3. Live effects, once per batch: new geofence events are recorded (kept 7
 *      days, by event id) and `pointsReceived` is published. The ledger marks the
 *      batch `live` before the store is called.
 *   4. Store the points in chunks of 500. All stored: the ledger marks the batch
 *      `stored`. A store that is not set up or not answering: the phone keeps the
 *      batch and resends it later; step 3 is skipped on the resend, and the store
 *      skips the points it already holds.
 *
 * Batches for one user are handled one at a time.
 *
 * @module location/application/usecases/IngestPoints
 */
import { parseIngestBatch } from '../../domain/IngestBatch.mjs';
import { newestAt } from '../../domain/Point.mjs';

export const STORE_CHUNK = 500;
const KEEP_MS = 7 * 24 * 60 * 60 * 1000;
const RETRY_UNCONFIGURED_S = 3600;
const RETRY_UNAVAILABLE_S = 60;

/**
 * @typedef {{kind: 'invalid', error: 'invalid_batch'|'too_large', message: string}
 *   | {kind: 'duplicate', batchId: string}
 *   | {kind: 'stored', batchId: string, store: {saved: number, duplicate: number, filtered: number}, rejected: Array<{id: string|null, reason: string}>}
 *   | {kind: 'store_unconfigured'|'store_unavailable'|'ledger_unavailable', batchId: string, retryAfterSeconds: number}} IngestOutcome
 */

export class IngestPoints {
  #store; #ledger; #events; #clock; #logger;
  /** @type {Map<string, Promise<unknown>>} */
  #queues = new Map();

  /**
   * @param {Object} deps
   * @param {import('../ports/ILocationStore.mjs').ILocationStore} deps.store
   * @param {import('../ports/IIngestLedger.mjs').IIngestLedger} deps.ledger
   * @param {import('../ports/ILocationEvents.mjs').ILocationEvents} deps.events
   * @param {import('../ports/IClock.mjs').IClock} deps.clock
   * @param {Object} [deps.logger]
   */
  constructor({ store, ledger, events, clock, logger = console }) {
    if (!store || !ledger || !events || !clock) throw new TypeError('IngestPoints requires store, ledger, events and clock');
    this.#store = store; this.#ledger = ledger; this.#events = events; this.#clock = clock; this.#logger = logger;
  }

  /**
   * @param {{user: string, body: unknown}} input - user: already authorized
   * @returns {Promise<IngestOutcome>}
   */
  async execute({ user, body }) {
    const parsed = parseIngestBatch(body);
    if (!parsed.ok) return { kind: 'invalid', error: parsed.error, message: parsed.message };
    const previous = this.#queues.get(user) ?? Promise.resolve();
    const run = previous.catch(() => {}).then(() => this.#ingest(user, parsed.batch, parsed.rejected));
    this.#queues.set(user, run);
    try {
      return await run;
    } finally {
      if (this.#queues.get(user) === run) this.#queues.delete(user);
    }
  }

  async #ingest(user, batch, rejected) {
    const { batchId } = batch;
    const nowMs = this.#clock.now();
    const nowIso = new Date(nowMs).toISOString();

    let ledger;
    try {
      ledger = pruned(this.#ledger.load(user), nowMs);
    } catch (error) {
      this.#logger.error?.('location.ingest.ledger_unreadable', { user, error: error?.message });
      return { kind: 'ledger_unavailable', batchId, retryAfterSeconds: RETRY_UNAVAILABLE_S };
    }
    const entry = ledger.batches[batchId] ?? { receivedAt: nowIso, live: false, stored: false };
    if (entry.stored) return { kind: 'duplicate', batchId };

    if (!entry.live) {
      const newEvents = batch.events.filter((event) => !ledger.events[event.id]);
      for (const event of newEvents) ledger.events[event.id] = nowIso;
      entry.live = true;
      ledger.batches[batchId] = entry;
      try {
        this.#ledger.save(user, ledger);
      } catch (error) {
        this.#logger.error?.('location.ingest.ledger_unwritable', { user, error: error?.message });
        return { kind: 'ledger_unavailable', batchId, retryAfterSeconds: RETRY_UNAVAILABLE_S };
      }
      try {
        await this.#events.pointsReceived({
          user, batchId, points: batch.points.length, events: newEvents.length, newestAt: newestAt(batch.points),
        });
      } catch (error) {
        this.#logger.warn?.('location.ingest.publish_failed', { user, batchId, error: error?.message });
      }
    }

    const totals = { saved: 0, duplicate: 0, filtered: 0 };
    for (let start = 0; start < batch.points.length; start += STORE_CHUNK) {
      const points = batch.points.slice(start, start + STORE_CHUNK);
      const answer = await this.#store.ingest({ user, sourceId: batch.sourceId, points });
      if (answer?.kind === 'ok') {
        totals.saved += answer.saved ?? 0;
        totals.duplicate += answer.duplicate ?? 0;
        totals.filtered += answer.filtered ?? 0;
        continue;
      }
      if (answer?.kind === 'unconfigured') {
        return { kind: 'store_unconfigured', batchId, retryAfterSeconds: RETRY_UNCONFIGURED_S };
      }
      this.#logger.warn?.('location.ingest.store_failed', { user, batchId, kind: answer?.kind ?? null, reason: answer?.reason ?? null, status: answer?.status ?? null });
      return { kind: 'store_unavailable', batchId, retryAfterSeconds: answer?.retryAfterSeconds ?? RETRY_UNAVAILABLE_S };
    }

    entry.stored = true;
    ledger.batches[batchId] = entry;
    try {
      this.#ledger.save(user, ledger);
    } catch (error) {
      // The store holds the points; a resend is skipped there, so answer stored.
      this.#logger.warn?.('location.ingest.ledger_unwritable', { user, batchId, error: error?.message });
    }
    this.#logger.info?.('location.ingest.stored', { user, batchId, points: batch.points.length, ...totals, rejected: rejected.length });
    return { kind: 'stored', batchId, store: totals, rejected };
  }
}

/** The ledger with entries older than 7 days dropped; a missing or odd ledger is empty. */
function pruned(raw, nowMs) {
  const cutoff = new Date(nowMs - KEEP_MS).toISOString();
  const batches = {};
  const events = {};
  for (const [id, entry] of Object.entries(raw?.batches ?? {})) {
    if (entry && typeof entry === 'object' && String(entry.receivedAt ?? '') >= cutoff) {
      batches[id] = { receivedAt: entry.receivedAt, live: entry.live === true, stored: entry.stored === true };
    }
  }
  for (const [id, receivedAt] of Object.entries(raw?.events ?? {})) {
    if (String(receivedAt ?? '') >= cutoff) events[id] = receivedAt;
  }
  return { batches, events };
}

export default IngestPoints;
