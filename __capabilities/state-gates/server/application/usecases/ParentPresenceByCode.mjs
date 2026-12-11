import {
  PARENT_CODE_CLAIM_TYPE, PARENT_PHONE_CLAIM_TYPE, PARENT_PHONE_ENROL_WINDOW_MS, candidateSteps, emptyGateState, isLockedOut, isParentCodeShape,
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
 *
 * The phone is the second method (`parent-phone.verified`, its own publisher):
 * `askPhone` raises an approval only that parent can decide, on a phone they
 * enrolled, with the device-trust biometric key; approvals hands the verified
 * decision to `phoneApproved`, which opens the same kind of grant (renewed and
 * locked like a code's). A phone is enrolled by an `askPhone({enrol: true})`
 * that is allowed only within two minutes of a right code for that parent on
 * that kiosk. Each request is single use, expires with the approval, and is
 * bound to the parent and the kiosk that asked. `phone` is
 * `{raise({subjectId, deviceId}) -> {ok, requestId, expiresAt} | {ok: false, code},
 * devicesFor(subjectId) -> deviceIds that can sign with a biometric key}`.
 */
const METHODS = Object.freeze({
  code: Object.freeze({ claimTypeId: PARENT_CODE_CLAIM_TYPE, prefix: 'parent-code', evidence: 'parent-code:totp' }),
  phone: Object.freeze({ claimTypeId: PARENT_PHONE_CLAIM_TYPE, prefix: 'parent-phone', evidence: 'parent-phone:biometric' }),
});
const REQUEST_ID = /^[A-Za-z0-9_.:-]{1,96}$/;

export class ParentPresenceByCode {
  #verifier; #directory; #observe; #observePhone; #phone; #enrolments; #now; #idleMs; #maxMs; #logger;
  #gates = new Map();
  #requests = new Map();
  #grants = new Map();
  #revisions = new Map();
  #queue = new Map();

  constructor({
    verifier, directory, observe, now, idleMs = PARENT_PRESENCE_IDLE_MS, maxMs = PARENT_PRESENCE_MAX_MS,
    phone = null, enrolments = null, observePhone = null, logger = null,
  }) {
    if (!verifier || !directory || typeof observe !== 'function' || typeof now !== 'function') {
      throw new TypeError('ParentPresenceByCode requires verifier, directory, observe and now');
    }
    if (phone && (!enrolments || typeof observePhone !== 'function')) {
      throw new TypeError('The phone method requires enrolments and observePhone');
    }
    // Without a phone publisher the phone claim is never written, not even `false`.
    observePhone ??= async () => { throw new Error('The parent-phone publisher is not wired'); };
    this.#verifier = verifier; this.#directory = directory; this.#observe = observe; this.#now = now;
    this.#phone = phone; this.#enrolments = enrolments; this.#observePhone = observePhone;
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

  async #publish(householdId, { subjectId, deviceId, value, nowMs, validUntil = null, method = 'code' }) {
    const { claimTypeId, prefix, evidence } = METHODS[method];
    const assertionId = `${prefix}:${subjectId}:${deviceId}`;
    const observe = method === 'phone' ? this.#observePhone : this.#observe;
    await observe(householdId, {
      assertionId,
      claimTypeId,
      subject: { kind: 'learner', id: subjectId },
      period: parentPresencePeriod(deviceId),
      value: value === true,
      sourceRevision: this.#revision(assertionId, nowMs),
      observedAt: nowMs,
      validFrom: nowMs,
      ...(value === true && validUntil != null ? { validUntil } : {}),
      evidenceRef: value === true ? evidence : `${prefix}:locked`,
    });
  }

  /** Publishes every method a grant was opened with; a method that fails to publish is dropped from it. */
  async #publishGrant(householdId, { subjectId, deviceId, nowMs, validUntil, methods }) {
    for (const method of methods) {
      await this.#publish(householdId, { subjectId, deviceId, value: true, nowMs, validUntil, method });
    }
  }

  #openGrant(key, { nowMs, validUntil, method }) {
    const previous = this.#grants.get(key);
    const live = previous && previous.validUntil > nowMs;
    this.#grants.set(key, {
      verifiedAt: nowMs, validUntil,
      methods: new Set([...(live ? previous.methods : []), method]),
      codeAt: method === 'code' ? nowMs : (live ? previous.codeAt ?? null : null),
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
      phones: await this.#phoneStates(householdId, parents),
    };
  }

  /**
   * Per parent: `ready` (a capable phone is enrolled), `setup` (a capable phone,
   * none enrolled yet) or `none`. Empty when the phone method is not wired.
   */
  async #phoneStates(householdId, parents) {
    if (!this.#phone) return {};
    const states = {};
    for (const subjectId of parents) {
      try {
        const capable = new Set(await this.#phone.devicesFor(subjectId));
        const enrolled = (await this.#enrolments.list(householdId, subjectId)).filter((e) => capable.has(e.deviceId));
        states[subjectId] = enrolled.length ? 'ready' : (capable.size ? 'setup' : 'none');
      } catch (error) {
        this.#log('warn', 'phone-state-failed', { householdId, subjectId, error: error.message });
        states[subjectId] = 'none';
      }
    }
    return states;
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
      this.#openGrant(`${householdId}|${subjectId}|${deviceId}`, { nowMs, validUntil, method: 'code' });
      this.#log('info', 'opened', { householdId, subjectId, deviceId, validUntil, method: 'code' });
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
      await this.#publishGrant(householdId, { subjectId, deviceId, nowMs, validUntil, methods: grant.methods });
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
      const key = `${householdId}|${subjectId}|${deviceId}`;
      const methods = this.#grants.get(key)?.methods ?? new Set();
      this.#grants.delete(key);
      for (const [requestId, request] of this.#requests) {
        if (request.key === key && request.state === 'pending') this.#requests.set(requestId, { ...request, state: 'refused' });
      }
      await this.#publish(householdId, { subjectId, deviceId, value: false, nowMs });
      // The phone claim too, so `any` reads two falses rather than a false and
      // a missing claim. Must succeed when the grant used the phone; a policy
      // without the phone claim is no reason to leave the code's lock unsaid.
      {
        try {
          await this.#publish(householdId, { subjectId, deviceId, value: false, nowMs, method: 'phone' });
        } catch (error) {
          if (methods.has('phone')) throw error;
        }
      }
      this.#log('info', 'locked', { householdId, subjectId, deviceId, reason: String(reason).slice(0, 32) });
      return { ok: true };
    });
  }

  /**
   * Asks the parent's phone. `{ok: true, requestId, expiresAt}`, or `{ok: false,
   * reason}`: `not-enrolled` (no enrolled phone, so set one up with the code
   * first), `already-open`, `limit`. `enrol` is allowed only within two minutes
   * of a right code for this parent on this kiosk (403 CODE_FIRST). Not wired,
   * or the approval type missing, is a 503.
   */
  askPhone(householdId, { subjectId, deviceId, enrol = false } = {}) {
    return this.#serial(householdId, async () => {
      this.#requireDevice(deviceId);
      await this.#requireParent(householdId, subjectId);
      if (!this.#phone) throw appError('The phone method is not set up', 'PARENT_PHONE_UNAVAILABLE', 503);
      const nowMs = this.#now();
      const key = `${householdId}|${subjectId}|${deviceId}`;
      if (enrol === true) {
        const grant = this.#grants.get(key);
        if (!grant || grant.validUntil <= nowMs || grant.codeAt == null || nowMs - grant.codeAt > PARENT_PHONE_ENROL_WINDOW_MS) {
          throw appError('Enter the parent code first', 'CODE_FIRST', 403);
        }
      } else if (!(await this.#enrolments.list(householdId, subjectId)).length) {
        return { ok: false, reason: 'not-enrolled' };
      }
      let raised;
      try {
        raised = await this.#phone.raise({ subjectId, deviceId });
      } catch (error) {
        this.#log('error', 'phone-raise-failed', { householdId, subjectId, deviceId, error: error.message });
        throw appError('The phone cannot be asked', 'PARENT_PHONE_UNAVAILABLE', 503);
      }
      if (!raised?.ok) {
        const code = raised?.code ?? 'UNKNOWN';
        this.#log('warn', 'phone-raise-refused', { householdId, subjectId, deviceId, code });
        if (code === 'ALREADY_OPEN') return { ok: false, reason: 'already-open' };
        if (code === 'LIMIT_REACHED') return { ok: false, reason: 'limit' };
        throw appError('The phone cannot be asked', 'PARENT_PHONE_UNAVAILABLE', 503);
      }
      for (const [id, request] of this.#requests) if (request.expiresAt <= nowMs) this.#requests.delete(id);
      this.#requests.set(raised.requestId, {
        key, householdId, subjectId, deviceId, enrol: enrol === true, expiresAt: raised.expiresAt, state: 'pending', validUntil: null,
      });
      this.#log('info', 'phone-asked', { householdId, subjectId, deviceId, requestId: raised.requestId, enrol: enrol === true });
      return { ok: true, requestId: raised.requestId, expiresAt: raised.expiresAt };
    });
  }

  /**
   * The approval's handoff: the phone's verified decision. Opens a grant only
   * for the request this class raised, still pending and in time, decided by
   * that parent with the biometric key, on an enrolled phone and key (or, for
   * an enrolment, enrols them). Used once.
   */
  phoneApproved(householdId, { requestId, subjectId, deviceId, approver } = {}) {
    return this.#serial(householdId, async () => {
      const nowMs = this.#now();
      const request = typeof requestId === 'string' && REQUEST_ID.test(requestId) ? this.#requests.get(requestId) : null;
      const refuse = (reason) => {
        if (request?.state === 'pending') this.#requests.set(requestId, { ...request, state: 'refused' });
        this.#log('warn', 'phone-refused', { householdId, requestId: request ? requestId : null, reason });
        return { ok: false, reason };
      };
      if (!request || request.householdId !== householdId) return refuse('unknown-request');
      if (request.state !== 'pending') return refuse('used');
      if (request.expiresAt <= nowMs) return refuse('expired');
      if (request.subjectId !== subjectId || request.deviceId !== deviceId) return refuse('mismatch');
      if (approver?.userId !== subjectId || approver?.biometric !== true) return refuse('not-the-parent');
      if (typeof approver.deviceId !== 'string' || typeof approver.keyId !== 'string') return refuse('no-proof');
      const capable = await this.#phone.devicesFor(subjectId);
      if (!capable.includes(approver.deviceId)) return refuse('not-their-phone');
      if (request.enrol) {
        await this.#enrolments.add(householdId, { subjectId, deviceId: approver.deviceId, keyId: approver.keyId, enrolledAt: nowMs });
        this.#log('info', 'phone-enrolled', { householdId, subjectId, phoneId: approver.deviceId, keyId: approver.keyId });
      } else {
        const enrolled = await this.#enrolments.list(householdId, subjectId);
        if (!enrolled.some((e) => e.deviceId === approver.deviceId && e.keyId === approver.keyId)) return refuse('not-enrolled');
      }
      const validUntil = nowMs + this.#idleMs;
      try {
        await this.#publish(householdId, { subjectId, deviceId, value: true, nowMs, validUntil, method: 'phone' });
      } catch (error) {
        this.#log('error', 'publish-failed', { householdId, subjectId, deviceId, method: 'phone', code: error.code ?? null, error: error.message });
        return refuse('gate-unavailable');
      }
      this.#openGrant(request.key, { nowMs, validUntil, method: 'phone' });
      this.#requests.set(requestId, { ...request, state: 'open', validUntil });
      this.#log('info', 'opened', { householdId, subjectId, deviceId, validUntil, method: 'phone', requestId });
      return { ok: true };
    });
  }

  /** The kiosk's poll: `{state: pending|open|refused|expired, validUntil?}`, only to the kiosk and parent that asked. */
  phoneStatus(householdId, { requestId, subjectId, deviceId } = {}) {
    const request = typeof requestId === 'string' ? this.#requests.get(requestId) : null;
    if (!request || request.householdId !== householdId || request.subjectId !== subjectId || request.deviceId !== deviceId) {
      throw appError('No such request', 'NOT_FOUND', 404);
    }
    if (request.state === 'pending' && request.expiresAt <= this.#now()) return { state: 'expired' };
    return request.state === 'open' ? { state: 'open', validUntil: request.validUntil } : { state: request.state };
  }
}

export default ParentPresenceByCode;
