/**
 * The adapters over what the backend's composition root injects: the clock and
 * zone, the household's people and their trusted devices, device trust's
 * challenges, and request ids.
 *
 * @module approvals/adapters/householdAdapters
 */
import { randomBytes } from 'node:crypto';
import { IClock } from '../application/ports/IClock.mjs';
import { IApproverDirectory } from '../application/ports/IApproverDirectory.mjs';
import { IProofChallenges } from '../application/ports/IProofChallenges.mjs';
import { IRequestIds } from '../application/ports/IRequestIds.mjs';
import { APPROVAL_PROOF_CONTEXT } from '../domain/ApprovalActions.mjs';

export class SystemClock extends IClock {
  #now; #timezone;

  /** @param {{now?: () => number, timezone: () => string|null}} deps */
  constructor({ now = () => Date.now(), timezone }) {
    super();
    if (typeof timezone !== 'function') throw new TypeError('SystemClock requires timezone');
    this.#now = now;
    this.#timezone = timezone;
  }

  nowMs() { return this.#now(); }

  timezone() { return this.#timezone() || 'UTC'; }
}

/**
 * Over the device file (`owner:` of each device), device trust's active keys and
 * the profiles' display names.
 */
export class InjectedApproverDirectory extends IApproverDirectory {
  #devicesOwnedBy; #hasActiveKey; #displayName;

  /**
   * @param {Object} deps
   * @param {(userId: string) => string[]} deps.devicesOwnedBy
   * @param {(deviceId: string, needs: 'device'|'biometric') => Promise<boolean>} deps.hasActiveKey
   * @param {(userId: string) => string|null} [deps.displayName]
   */
  constructor({ devicesOwnedBy, hasActiveKey, displayName = () => null }) {
    super();
    if (typeof devicesOwnedBy !== 'function' || typeof hasActiveKey !== 'function') {
      throw new TypeError('InjectedApproverDirectory requires devicesOwnedBy and hasActiveKey');
    }
    this.#devicesOwnedBy = devicesOwnedBy; this.#hasActiveKey = hasActiveKey; this.#displayName = displayName;
  }

  async devicesFor(userId, strength) {
    const capable = [];
    for (const deviceId of this.#devicesOwnedBy(userId) ?? []) {
      if (await this.#hasActiveKey(deviceId, strength)) capable.push(deviceId);
    }
    return capable;
  }

  displayName(userId) {
    const name = this.#displayName(userId);
    return typeof name === 'string' && name.trim() ? name.trim() : userId;
  }
}

/** Over device trust's challenge issuer. */
export class DeviceTrustProofChallenges extends IProofChallenges {
  #issueChallenge; #logger;

  /** @param {{issueChallenge: Function, logger?: Object}} deps */
  constructor({ issueChallenge, logger = null }) {
    super();
    if (typeof issueChallenge !== 'function') throw new TypeError('DeviceTrustProofChallenges requires issueChallenge');
    this.#issueChallenge = issueChallenge;
    this.#logger = logger;
  }

  issue({ deviceId, subject, ttlMs }) {
    const issued = this.#issueChallenge({ deviceId, context: APPROVAL_PROOF_CONTEXT, subject, ttlMs: Math.round(ttlMs) });
    if (issued?.ok) return issued.challenge;
    this.#logger?.warn?.('approvals.challenge-refused', { deviceId, subject, code: issued?.code ?? null });
    return null;
  }
}

const ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789';

export class RandomRequestIds extends IRequestIds {
  next() {
    const bytes = randomBytes(16);
    let id = 'apr-';
    for (const byte of bytes) id += ALPHABET[byte % ALPHABET.length];
    return id;
  }
}
