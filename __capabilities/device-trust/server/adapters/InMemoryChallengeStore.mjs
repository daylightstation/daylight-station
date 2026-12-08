/**
 * InMemoryChallengeStore: IChallengeStore in this process. A restart forgets
 * every challenge, which only makes a device ask again.
 *
 * `consume` reads and marks in one synchronous step, so two requests racing on
 * one nonce cannot both see it unused. A used id is remembered until its
 * expiry, so a replay answers `used: true` (NONCE_USED) rather than unknown.
 * Bounded: at most `perDevice` live challenges per device (the oldest goes) and
 * expired entries are dropped as new ones are issued.
 *
 * @module device-trust/adapters/InMemoryChallengeStore
 */
import { randomBytes } from 'node:crypto';
import { IChallengeStore } from '../application/ports/IChallengeStore.mjs';

const base64url = (buf) => buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

export class InMemoryChallengeStore extends IChallengeStore {
  #entries = new Map();
  #nowMs; #perDevice; #random;

  /**
   * @param {{nowMs?: () => number, perDevice?: number, random?: (n: number) => Buffer}} [deps]
   */
  constructor({ nowMs = () => Date.now(), perDevice = 32, random = randomBytes } = {}) {
    super();
    this.#nowMs = nowMs;
    this.#perDevice = perDevice;
    this.#random = random;
  }

  issue({ deviceId, context, subject = null, expiresAtMs }) {
    this.#prune();
    const live = [...this.#entries.values()].filter((e) => e.challenge.deviceId === deviceId && !e.used);
    while (live.length >= this.#perDevice) this.#entries.delete(live.shift().challenge.id);
    const challenge = Object.freeze({
      id: `c-${base64url(this.#random(12))}`,
      nonce: base64url(this.#random(32)),
      deviceId, context, subject, expiresAtMs,
    });
    this.#entries.set(challenge.id, { challenge, used: false });
    return challenge;
  }

  consume(id) {
    const entry = typeof id === 'string' ? this.#entries.get(id) : undefined;
    if (!entry) return null;
    const used = entry.used;
    entry.used = true;
    return { used, challenge: entry.challenge };
  }

  #prune() {
    const now = this.#nowMs();
    for (const [id, entry] of this.#entries) {
      if (entry.challenge.expiresAtMs <= now) this.#entries.delete(id);
    }
  }
}

export default InMemoryChallengeStore;
