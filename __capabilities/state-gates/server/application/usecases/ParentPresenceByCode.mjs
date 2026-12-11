import {
  PARENT_CODE_CLAIM_TYPE, candidateSteps, emptyGateState, isLockedOut, isParentCodeShape,
  isPresenceDeviceId, parentPresencePeriod, recordAttempt,
} from "../../domain/index.mjs";
import { appError } from "../errors.mjs";

export const PARENT_PRESENCE_IDLE_MS = 5 * 60 * 1000;
export const PARENT_PRESENCE_MAX_MS = 60 * 60 * 1000;

/**
 * The six-digit code as a parent-presence method.
 *
 * A right code for a parent publishes `parent-code.verified = true` for that
 * parent on that kiosk's period (`parent-present:<deviceId>`), valid for
 * `idleMs`. The kiosk keeps it alive with `renew` while the parent is using it,
 * never past `maxMs` from the code; `lock` publishes `false`. What that claim
 * opens is the household policy's business (the installed graph reads it
 * through gate `parent.present`, entitlement `piano.adult-profile`).
 *
 * The secret never reaches this class; the verifier answers which step a code
 * matched. Wrong codes are counted per household, across every kiosk and every
 * parent, with the tablet's lockout ladder (domain `ParentPresence`). Attempts
 * run one at a time, so parallel guesses cannot share a free try. A restart
 * forgets the open grants (renew then fails, and the kiosk locks) and the
 * lockout run.
 */
export class ParentPresenceByCode {
  #verifier; #directory; #observe; #now; #idleMs; #maxMs; #logger;
  #gates = new Map();
  #grants = new Map();
  #revisions = new Map();
  #queue = new Map();

  constructor({ verifier, directory, observe, now, idleMs = PARENT_PRESENCE_IDLE_MS, maxMs = PARENT_PRESENCE_MAX_MS, logger = null }) {
    if (!verifier || !directory || typeof observe !== 'function' || typeof now !== 'function') {
      throw new TypeError('ParentPresenceByCode requires verifier, directory, observe and now');
    }
    this.#verifier = verifier; this.#directory = directory; this.#observe = observe; this.#now = now;
    this.#idleMs = idleMs; this.#maxMs = maxMs; this.#logger = logger;
  }

  #log(level, event, fields) {
    try { this.#logger?.[level]?.(`state-gates.parent-code.${event}`, fields); } catch { /* never let a log decide */ }
  }

  #serial(householdId, task) {
    const previous = this.#queue.get(householdId) ?? Promise.resolve();
    const run = previous.catch(() => {}).then(task);
    this.#queue.set(householdId, run.catch(() => {}));
    return run;
  }

  #revision(assertionId, nowMs) {
    const next = Math.max(Math.max(1, Math.trunc(nowMs)), (this.#revisions.get(assertionId) ?? 0) + 1);
    this.#revisions.set(assertionId, next);
    return next;
  }

  async #publish(householdId, { subjectId, deviceId, value, nowMs, validUntil = null }) {
    const assertionId = `parent-code:${subjectId}:${deviceId}`;
    await this.#observe(householdId, {
      assertionId,
      claimTypeId: PARENT_CODE_CLAIM_TYPE,
      subject: { kind: 'learner', id: subjectId },
      period: parentPresencePeriod(deviceId),
      value: value === true,
      sourceRevision: this.#revision(assertionId, nowMs),
      observedAt: nowMs,
      validFrom: nowMs,
      ...(value === true && validUntil != null ? { validUntil } : {}),
      evidenceRef: value === true ? 'parent-code:totp' : 'parent-code:locked',
    });
  }

  async #requireParent(householdId, subjectId) {
    if (typeof subjectId !== 'string' || !subjectId || subjectId.length > 128) {
      throw appError('subjectId is required', 'VALIDATION_ERROR', 400);
    }
    let parents;
    try {
      parents = await this.#directory.parentIds(householdId);
    } catch (error) {
      this.#log('error', 'directory-failed', { householdId, error: error.message });
      throw appError('The parent list cannot be read', 'PARENT_CODE_UNAVAILABLE', 503);
    }
    if (!parents.includes(subjectId)) throw appError('Not a parent', 'NOT_A_PARENT', 403);
  }

  #requireDevice(deviceId) {
    if (!isPresenceDeviceId(deviceId)) throw appError('deviceId is required', 'VALIDATION_ERROR', 400);
  }

  /** What a kiosk needs before it asks: whose profiles take the code, and whether it can be checked. */
  async status(householdId) {
    let parents = [];
    let configured = false;
    try { parents = await this.#directory.parentIds(householdId); } catch { parents = null; }
    try { configured = await this.#verifier.isConfigured(householdId); } catch { configured = false; }
    if (parents === null) throw appError('The parent list cannot be read', 'PARENT_CODE_UNAVAILABLE', 503);
    const gate = this.#gates.get(householdId) ?? emptyGateState();
    const nowMs = this.#now();
    return {
      parents: [...parents],
      configured,
      idleMs: this.#idleMs,
      lockedOutUntil: isLockedOut(gate, nowMs) ? gate.lockedOutUntilMs : null,
    };
  }

  /**
   * One code. `{ok: true, validUntil}`, or `{ok: false, reason: 'wrong'|'locked', lockedOutUntil?}`.
   * Not set up or unreadable is a 503: the kiosk fails closed and says so.
   */
  verify(householdId, { subjectId, deviceId, code } = {}) {
    return this.#serial(householdId, async () => {
      this.#requireDevice(deviceId);
      await this.#requireParent(householdId, subjectId);
      const nowMs = this.#now();
      const gate = this.#gates.get(householdId) ?? emptyGateState();
      if (isLockedOut(gate, nowMs)) {
        this.#log('warn', 'refused-locked', { householdId, subjectId, deviceId, lockedOutUntil: gate.lockedOutUntilMs });
        return { ok: false, reason: 'locked', lockedOutUntil: gate.lockedOutUntilMs };
      }
      let configured;
      try { configured = await this.#verifier.isConfigured(householdId); } catch { configured = false; }
      if (!configured) {
        this.#log('error', 'not-configured', { householdId });
        throw appError('The parent code is not set up', 'PARENT_CODE_UNAVAILABLE', 503);
      }
      let matchedStep = null;
      if (isParentCodeShape(code)) {
        try {
          matchedStep = await this.#verifier.matchStep(householdId, code, candidateSteps(nowMs, gate.lastUsedStep));
        } catch (error) {
          this.#log('error', 'verifier-failed', { householdId, error: error.message });
          throw appError('The parent code cannot be checked', 'PARENT_CODE_UNAVAILABLE', 503);
        }
      }
      const { result, state } = recordAttempt(gate, { matchedStep, nowMs });
      this.#gates.set(householdId, state);
      if (result !== 'open') {
        const lockedOutUntil = isLockedOut(state, nowMs) ? state.lockedOutUntilMs : null;
        this.#log('warn', 'wrong', { householdId, subjectId, deviceId, failures: state.failures, lockedOutUntil });
        return { ok: false, reason: 'wrong', ...(lockedOutUntil ? { lockedOutUntil } : {}) };
      }
      const validUntil = nowMs + this.#idleMs;
      try {
        await this.#publish(householdId, { subjectId, deviceId, value: true, nowMs, validUntil });
      } catch (error) {
        // Most often the household policy does not declare the parent-code claim yet.
        this.#log('error', 'publish-failed', { householdId, subjectId, deviceId, code: error.code ?? null, error: error.message });
        throw appError('The parent gate is not available', 'PARENT_CODE_UNAVAILABLE', 503);
      }
      this.#grants.set(`${householdId}|${subjectId}|${deviceId}`, { verifiedAt: nowMs, validUntil });
      this.#log('info', 'opened', { householdId, subjectId, deviceId, validUntil });
      return { ok: true, validUntil };
    });
  }

  /** Keep an open grant alive while the parent is at the kiosk; never past `maxMs` from the code. */
  renew(householdId, { subjectId, deviceId } = {}) {
    return this.#serial(householdId, async () => {
      this.#requireDevice(deviceId);
      await this.#requireParent(householdId, subjectId);
      const key = `${householdId}|${subjectId}|${deviceId}`;
      const grant = this.#grants.get(key);
      const nowMs = this.#now();
      if (!grant || grant.validUntil <= nowMs) {
        this.#grants.delete(key);
        return { ok: false, reason: 'expired' };
      }
      const validUntil = Math.min(nowMs + this.#idleMs, grant.verifiedAt + this.#maxMs);
      if (validUntil <= nowMs) {
        this.#grants.delete(key);
        return { ok: false, reason: 'expired' };
      }
      await this.#publish(householdId, { subjectId, deviceId, value: true, nowMs, validUntil });
      this.#grants.set(key, { ...grant, validUntil });
      return { ok: true, validUntil };
    });
  }

  /** The kiosk is done with this parent: publish `false` so the gate reads unsatisfied at once. */
  lock(householdId, { subjectId, deviceId, reason = 'kiosk' } = {}) {
    return this.#serial(householdId, async () => {
      this.#requireDevice(deviceId);
      await this.#requireParent(householdId, subjectId);
      const nowMs = this.#now();
      this.#grants.delete(`${householdId}|${subjectId}|${deviceId}`);
      await this.#publish(householdId, { subjectId, deviceId, value: false, nowMs });
      this.#log('info', 'locked', { householdId, subjectId, deviceId, reason: String(reason).slice(0, 32) });
      return { ok: true };
    });
  }
}

export default ParentPresenceByCode;
