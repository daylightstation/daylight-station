/**
 * IssueChallenge: a single-use nonce for one device and one context. An
 * enrollment's nonce becomes the key's attestation challenge; any other context's
 * nonce goes into a signed statement. With no subject, the statement's subject is
 * the challenge's own id (a hello signs against the challenge it was sent).
 *
 * @module device-trust/application/usecases/IssueChallenge
 */
import { CHALLENGE_CONTEXTS, INTERACTIVE_CHALLENGE_TTL_MS } from '../../domain/ProofPolicy.mjs';

const DEVICE_ID = /^[A-Za-z0-9._-]{1,96}$/;
const SUBJECT = /^[^\n\r]{1,200}$/;
const MAX_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export class IssueChallenge {
  #challenges; #clock;

  /** @param {{challenges: import('../ports/IChallengeStore.mjs').IChallengeStore, clock: import('../ports/IClock.mjs').IClock}} deps */
  constructor({ challenges, clock }) {
    if (!challenges || !clock) throw new TypeError('IssueChallenge requires challenges and clock');
    this.#challenges = challenges;
    this.#clock = clock;
  }

  /**
   * @param {{deviceId: string, context: string, subject?: string|null, ttlMs?: number}} input
   * @returns {{ok: true, challenge: {id: string, nonce: string, expiresAt: string}}|{ok: false, code: string}}
   */
  execute({ deviceId, context, subject = null, ttlMs = INTERACTIVE_CHALLENGE_TTL_MS }) {
    if (typeof deviceId !== 'string' || !DEVICE_ID.test(deviceId)) return { ok: false, code: 'DEVICE_INVALID' };
    if (!CHALLENGE_CONTEXTS.includes(context)) return { ok: false, code: 'CONTEXT_UNKNOWN' };
    if (subject != null && (typeof subject !== 'string' || !SUBJECT.test(subject))) return { ok: false, code: 'SUBJECT_INVALID' };
    if (!Number.isInteger(ttlMs) || ttlMs < 1000 || ttlMs > MAX_TTL_MS) return { ok: false, code: 'TTL_INVALID' };
    const expiresAtMs = this.#clock.nowMs() + ttlMs;
    const issued = this.#challenges.issue({ deviceId, context, subject, expiresAtMs });
    return { ok: true, challenge: { id: issued.id, nonce: issued.nonce, expiresAt: new Date(expiresAtMs).toISOString() } };
  }
}

export default IssueChallenge;
