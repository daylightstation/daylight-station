import {
  PARENT_PHONE_ENROL_WINDOW_MS, PARENT_UNLOCK_AREAS, candidateSteps, emptyGateState, isLockedOut,
  isParentCodeShape, isParentUnlockArea, isPresenceDeviceId, parentUnlockPeriod, recordAttempt,
} from "../../domain/index.mjs";
import { appError } from "../errors.mjs";

export const PARENT_UNLOCK_IDLE_MS = 5 * 60 * 1000;
export const PARENT_UNLOCK_MAX_MS = 60 * 60 * 1000;

const METHODS = Object.freeze({
  code: Object.freeze({ evidence: 'parent-code:totp' }),
  phone: Object.freeze({ evidence: 'parent-phone:biometric' }),
});
const REQUEST_ID = /^[A-Za-z0-9_.:-]{1,96}$/;
/** A parent's phone is asked about a different user or area at most this often (one pending ask is replaced, never stacked). */
export const PARENT_PHONE_SUPERSEDE_MS = 15_000;
const sameAreas = (a = [], b = []) => a.length === b.length && a.every((x) => b.includes(x));

/**
 * Parent-locked areas on a shared kiosk.
 *
 * A parent unlocks an area (`games`, `curfew`; domain PARENT_UNLOCK_AREAS) for
 * whoever is selected on one kiosk: claim `parent-unlock.<area> = true` for that
 * user on the kiosk's period (`parent-unlock:<deviceId>`), valid for `idleMs`.
 * The kiosk renews it while in use (never past `maxMs` from the unlock) and
 * locks it, every area at once, when the parent is done, after `idleMs` idle,
 * or when the selection changes. What an area opens is the household policy's
 * business (entitlements `piano.parent-games`, `piano.curfew-lift`). `games` is
 * only for a parent's own profile; a child's games stay on schoolwork.
 *
 * Who proves it. The selected user may be a child, so the proof is about a
 * parent being at the kiosk, not about the selected profile:
 * - the six-digit code is the household's one parent code (the tablet padlock's
 *   TOTP), so it proves "a parent is here", not which one; the claim carries
 *   evidence `parent-code:totp` and no actor. Wrong codes are counted per
 *   household with the tablet's lockout ladder; attempts run one at a time.
 * - the phone names the parent: `askPhone` raises an approval that only the
 *   chosen parent (`approverId`) can decide, on a phone they enrolled, with the
 *   device-trust biometric key. Approvals hands the verified decision to
 *   `phoneApproved`. A phone is enrolled by an `askPhone({enrol: true})` allowed
 *   only within two minutes of a right code on that kiosk. Each request is single
 *   use, expires with the approval (its own window, not the kiosk pad's), and is
 *   bound to the kiosk, the selected user and the areas asked. One outstanding
 *   ask per parent per kiosk: asking again refreshes it. A wrong code or a
 *   lockout asks every enrolled parent by itself. The phone is never blocked by
 *   the code lockout, and its approval clears it.
 *
 * One unlock per kiosk at a time: a new one for another user locks the old.
 * A restart forgets open unlocks (renew then fails and the kiosk locks; the
 * claims run out on their own) and the lockout run. The secret never reaches
 * this class; the verifier answers which step a code matched.
 *
 * `phone` is `{raise({subjectId, deviceId, item}) -> {ok, requestId, expiresAt} |
 * {ok: false, code}, withdraw({requestId, deviceId}), devicesFor(userId) ->
 * device ids that can sign with a biometric key}`; the approval's subject is
 * the approving parent and its item says who and what ("Unlock Games for Sam
 * on the piano").
 */
export class ParentUnlocks {
  #verifier; #directory; #observe; #phone; #enrolments; #now; #idleMs; #maxMs; #logger;
  #gates = new Map();
  #unlocks = new Map();
  #codeAt = new Map();
  #requests = new Map();
  #revisions = new Map();
  #queue = new Map();

  constructor({
    verifier, directory, observe, now, idleMs = PARENT_UNLOCK_IDLE_MS, maxMs = PARENT_UNLOCK_MAX_MS,
    phone = null, enrolments = null, logger = null,
  }) {
    if (!verifier || !directory || typeof observe !== 'function' || typeof now !== 'function') {
      throw new TypeError('ParentUnlocks requires verifier, directory, observe and now');
    }
    if (phone && !enrolments) throw new TypeError('The phone method requires enrolments');
    this.#verifier = verifier; this.#directory = directory; this.#observe = observe; this.#now = now;
    this.#phone = phone; this.#enrolments = enrolments;
    this.#idleMs = idleMs; this.#maxMs = maxMs; this.#logger = logger;
  }

  #log(level, event, fields) {
    try { this.#logger?.[level]?.(`state-gates.parent-unlock.${event}`, fields); } catch { /* never let a log decide */ }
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

  /** `observe(householdId, method, assertion)`: the method picks the publisher. */
  async #publish(householdId, { subjectId, deviceId, area, method, value, nowMs, validUntil = null }) {
    const assertionId = `${method}:${area}:${subjectId}:${deviceId}`;
    await this.#observe(householdId, method, {
      assertionId,
      claimTypeId: PARENT_UNLOCK_AREAS[area].claimTypeId,
      subject: { kind: 'learner', id: subjectId },
      period: parentUnlockPeriod(deviceId),
      value: value === true,
      sourceRevision: this.#revision(assertionId, nowMs),
      observedAt: nowMs,
      validFrom: nowMs,
      ...(value === true && validUntil != null ? { validUntil } : {}),
      evidenceRef: value === true ? METHODS[method].evidence : `parent-${method}:locked`,
    });
  }

  async #parents(householdId) {
    try {
      return await this.#directory.parentIds(householdId);
    } catch (error) {
      this.#log('error', 'directory-failed', { householdId, error: error.message });
      throw appError('The parent list cannot be read', 'PARENT_CODE_UNAVAILABLE', 503);
    }
  }

  /** The selected user and the areas asked, checked: a member, known areas, `games` only on a parent. */
  async #requireTarget(householdId, { subjectId, deviceId, areas }) {
    if (!isPresenceDeviceId(deviceId)) throw appError('deviceId is required', 'VALIDATION_ERROR', 400);
    if (typeof subjectId !== 'string' || !subjectId || subjectId.length > 128) throw appError('subjectId is required', 'VALIDATION_ERROR', 400);
    const list = Array.isArray(areas) ? [...new Set(areas)] : [];
    if (!list.length || !list.every(isParentUnlockArea)) throw appError('areas must name parent-locked areas', 'VALIDATION_ERROR', 400);
    let members;
    try { members = await this.#directory.memberIds(householdId); } catch (error) {
      this.#log('error', 'directory-failed', { householdId, error: error.message });
      throw appError('The household cannot be read', 'PARENT_CODE_UNAVAILABLE', 503);
    }
    if (!members.includes(subjectId)) throw appError('Not a household member', 'NOT_A_MEMBER', 403);
    if (list.some((area) => PARENT_UNLOCK_AREAS[area].parentsOnly)) {
      const parents = await this.#parents(householdId);
      if (!parents.includes(subjectId)) throw appError('Only a parent profile has this area', 'NOT_A_PARENT', 403);
    }
    return list;
  }

  /** Opens (or widens) the kiosk's unlock for the user, locking another user's first. */
  async #open(householdId, { subjectId, deviceId, areas, method, nowMs }) {
    const key = `${householdId}|${deviceId}`;
    const previous = this.#unlocks.get(key);
    if (previous && previous.subjectId !== subjectId) await this.#lockUnlock(householdId, deviceId, previous, nowMs);
    const live = previous && previous.subjectId === subjectId && previous.validUntil > nowMs;
    const validUntil = nowMs + this.#idleMs;
    const unlock = {
      subjectId,
      areas: new Set([...(live ? previous.areas : []), ...areas]),
      methods: new Set([...(live ? previous.methods : []), method]),
      // A fresh proof (code or phone) starts a new hour; renewing never does.
      openedAt: nowMs,
      validUntil,
    };
    try {
      for (const area of unlock.areas) {
        for (const m of unlock.methods) await this.#publish(householdId, { subjectId, deviceId, area, method: m, value: true, nowMs, validUntil });
      }
    } catch (error) {
      // Most often the household policy does not declare the area's claim yet.
      this.#log('error', 'publish-failed', { householdId, subjectId, deviceId, method, code: error.code ?? null, error: error.message });
      throw appError('The parent gate is not available', 'PARENT_CODE_UNAVAILABLE', 503);
    }
    this.#unlocks.set(key, unlock);
    this.#log('info', 'opened', { householdId, subjectId, deviceId, areas: [...unlock.areas], method, validUntil });
    return { ok: true, validUntil, areas: [...unlock.areas], capUntil: unlock.openedAt + this.#maxMs, capForMs: this.#maxMs };
  }

  /** Publishes false for every area of an unlock, under both methods (a method never used may refuse; that is fine). */
  async #lockUnlock(householdId, deviceId, { subjectId, areas, methods = new Set() }, nowMs) {
    let failure = null;
    for (const area of areas) {
      for (const method of Object.keys(METHODS)) {
        try {
          await this.#publish(householdId, { subjectId, deviceId, area, method, value: false, nowMs });
        } catch (error) {
          if (methods.has(method)) failure = error;
        }
      }
    }
    if (failure) throw failure;
  }

  /**
   * What a kiosk needs, and the one truth it follows: who the parents are,
   * whether the code can be checked, each parent's phone, the code lockout
   * (also as `lockedOutForMs`, so a kiosk with a drifting clock counts down
   * right), and with `deviceId` that kiosk's open unlock (a phone may have
   * approved it after the pad closed) and its outstanding phone asks.
   */
  async status(householdId, { deviceId = null } = {}) {
    const parents = await this.#parents(householdId);
    let configured = false;
    try { configured = await this.#verifier.isConfigured(householdId); } catch { configured = false; }
    const nowMs = this.#now();
    const gate = this.#gates.get(householdId) ?? emptyGateState();
    const locked = isLockedOut(gate, nowMs);
    const result = {
      parents: [...parents],
      configured,
      idleMs: this.#idleMs,
      lockedOutUntil: locked ? gate.lockedOutUntilMs : null,
      lockedOutForMs: locked ? gate.lockedOutUntilMs - nowMs : 0,
      phones: await this.#phoneStates(householdId, parents),
    };
    if (isPresenceDeviceId(deviceId)) {
      const key = `${householdId}|${deviceId}`;
      const open = this.#unlocks.get(key);
      result.unlock = open && open.validUntil > nowMs
        ? {
          subjectId: open.subjectId, areas: [...open.areas], validUntil: open.validUntil, validForMs: open.validUntil - nowMs,
          capUntil: open.openedAt + this.#maxMs, capForMs: open.openedAt + this.#maxMs - nowMs,
        }
        : null;
      result.asks = [...this.#requests.values()]
        .filter((r) => r.key === key && r.state === 'pending' && r.expiresAt > nowMs)
        .map((r) => ({ approverId: r.approverId, expiresAt: r.expiresAt, enrol: r.enrol, subjectId: r.subjectId, areas: [...r.areas] }));
    }
    return result;
  }

  /** Per parent: `ready` (an enrolled capable phone), `setup` (capable, none enrolled) or `none`. Empty when not wired. */
  async #phoneStates(householdId, parents) {
    if (!this.#phone) return {};
    const states = {};
    for (const parentId of parents) {
      try {
        const capable = new Set(await this.#phone.devicesFor(parentId));
        const enrolled = (await this.#enrolments.list(householdId, parentId)).filter((e) => capable.has(e.deviceId));
        states[parentId] = enrolled.length ? 'ready' : (capable.size ? 'setup' : 'none');
      } catch (error) {
        this.#log('warn', 'phone-state-failed', { householdId, parentId, error: error.message });
        states[parentId] = 'none';
      }
    }
    return states;
  }

  /**
   * The household parent code, unlocking `areas` for the selected user on this
   * kiosk. `{ok: true, validUntil, areas}`, or `{ok: false, reason: 'wrong'|'locked',
   * lockedOutUntil?}`. Not set up or unreadable is a 503: the kiosk stays locked.
   */
  verify(householdId, { subjectId, deviceId, areas, code } = {}) {
    return this.#serial(householdId, async () => {
      const list = await this.#requireTarget(householdId, { subjectId, deviceId, areas });
      const nowMs = this.#now();
      const gate = this.#gates.get(householdId) ?? emptyGateState();
      if (isLockedOut(gate, nowMs)) {
        this.#log('warn', 'refused-locked', { householdId, subjectId, deviceId, lockedOutUntil: gate.lockedOutUntilMs });
        this.#notifyLater(householdId, { subjectId, deviceId, areas: list });
        return { ok: false, reason: 'locked', lockedOutUntil: gate.lockedOutUntilMs, lockedOutForMs: gate.lockedOutUntilMs - nowMs };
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
          // Every step in the window, used ones too: a code already used is
          // "wait for the next code", not a wrong try (it counts toward no lockout).
          matchedStep = await this.#verifier.matchStep(householdId, code, candidateSteps(nowMs));
        } catch (error) {
          this.#log('error', 'verifier-failed', { householdId, error: error.message });
          throw appError('The parent code cannot be checked', 'PARENT_CODE_UNAVAILABLE', 503);
        }
      }
      if (matchedStep != null && matchedStep <= gate.lastUsedStep) {
        this.#log('info', 'code-reused', { householdId, subjectId, deviceId });
        return { ok: false, reason: 'used' };
      }
      const { result, state } = recordAttempt(gate, { matchedStep, nowMs });
      this.#gates.set(householdId, state);
      if (result !== 'open') {
        const lockedOutUntil = isLockedOut(state, nowMs) ? state.lockedOutUntilMs : null;
        this.#log('warn', 'wrong', { householdId, subjectId, deviceId, failures: state.failures, lockedOutUntil });
        // A lockout (not every wrong code) asks the parents' phones.
        if (lockedOutUntil) this.#notifyLater(householdId, { subjectId, deviceId, areas: list });
        return { ok: false, reason: 'wrong', ...(lockedOutUntil ? { lockedOutUntil, lockedOutForMs: lockedOutUntil - nowMs } : {}) };
      }
      this.#codeAt.set(`${householdId}|${deviceId}`, nowMs);
      return this.#open(householdId, { subjectId, deviceId, areas: list, method: 'code', nowMs });
    });
  }

  /** Keeps the kiosk's unlock alive while it is used; never past `maxMs` from when it opened. */
  renew(householdId, { deviceId } = {}) {
    return this.#serial(householdId, async () => {
      if (!isPresenceDeviceId(deviceId)) throw appError('deviceId is required', 'VALIDATION_ERROR', 400);
      const key = `${householdId}|${deviceId}`;
      const unlock = this.#unlocks.get(key);
      const nowMs = this.#now();
      const validUntil = unlock ? Math.min(nowMs + this.#idleMs, unlock.openedAt + this.#maxMs) : 0;
      if (!unlock || unlock.validUntil <= nowMs || validUntil <= nowMs) {
        this.#unlocks.delete(key);
        return { ok: false, reason: 'expired' };
      }
      for (const area of unlock.areas) {
        for (const method of unlock.methods) {
          await this.#publish(householdId, { subjectId: unlock.subjectId, deviceId, area, method, value: true, nowMs, validUntil });
        }
      }
      this.#unlocks.set(key, { ...unlock, validUntil });
      return { ok: true, validUntil, capUntil: unlock.openedAt + this.#maxMs, capForMs: unlock.openedAt + this.#maxMs - nowMs };
    });
  }

  /**
   * Locks everything open on the kiosk. `subjectId`/`areas` name what the kiosk
   * believes is open, so a lock after a restart still publishes `false`.
   */
  lock(householdId, { deviceId, subjectId = null, areas = null, reason = 'kiosk' } = {}) {
    return this.#serial(householdId, async () => {
      if (!isPresenceDeviceId(deviceId)) throw appError('deviceId is required', 'VALIDATION_ERROR', 400);
      const nowMs = this.#now();
      const key = `${householdId}|${deviceId}`;
      const known = this.#unlocks.get(key) ?? null;
      this.#unlocks.delete(key);
      for (const [requestId, request] of this.#requests) {
        if (request.key === key && request.state === 'pending') this.#requests.set(requestId, { ...request, state: 'refused' });
      }
      const targets = [];
      if (known) targets.push(known);
      const named = Array.isArray(areas) ? areas.filter(isParentUnlockArea) : [];
      if (typeof subjectId === 'string' && subjectId && named.length && !(known && known.subjectId === subjectId)) {
        targets.push({ subjectId, areas: new Set(named), methods: new Set() });
      }
      for (const target of targets) await this.#lockUnlock(householdId, deviceId, target, nowMs);
      this.#log('info', 'locked', { householdId, deviceId, subjectId: known?.subjectId ?? subjectId, reason: String(reason).slice(0, 32) });
      return { ok: true };
    });
  }

  /**
   * Asks a parent's phone to unlock `areas` for the selected user (or, with
   * `enrol`, right after a right code on this kiosk, to enrol that parent's
   * phone). `{ok: true, requestId, expiresAt}` or `{ok: false, reason}`:
   * `not-enrolled`, `already-open`, `limit`. Enrol without a fresh code is a 403
   * CODE_FIRST; a non-parent approver a 403; not wired a 503.
   */
  askPhone(householdId, { subjectId, deviceId, areas = null, approverId, enrol = false } = {}) {
    return this.#serial(householdId, async () => {
      if (!isPresenceDeviceId(deviceId)) throw appError('deviceId is required', 'VALIDATION_ERROR', 400);
      const parents = await this.#parents(householdId);
      if (typeof approverId !== 'string' || !parents.includes(approverId)) throw appError('Not a parent', 'NOT_A_PARENT', 403);
      if (!this.#phone) throw appError('The phone method is not set up', 'PARENT_PHONE_UNAVAILABLE', 503);
      const nowMs = this.#now();
      const key = `${householdId}|${deviceId}`;
      let list = [];
      if (enrol === true) {
        const codeAt = this.#codeAt.get(key);
        if (codeAt == null || nowMs - codeAt > PARENT_PHONE_ENROL_WINDOW_MS) throw appError('Enter the parent code first', 'CODE_FIRST', 403);
      } else {
        list = await this.#requireTarget(householdId, { subjectId, deviceId, areas });
        if (!(await this.#enrolments.list(householdId, approverId)).length) return { ok: false, reason: 'not-enrolled' };
      }
      return this.#ask(householdId, {
        key, deviceId, approverId, enrol: enrol === true,
        subjectId: enrol === true ? null : subjectId, areas: list, nowMs,
      });
    });
  }

  /**
   * One outstanding phone ask per parent per kiosk: while one is pending it is
   * refreshed (bound to the latest user and areas) instead of raising another,
   * so mashing keys cannot stack notifications on a phone. The approval keeps
   * its own window (the approvals type's `expires_after`) whether or not the
   * kiosk's pad is still open.
   */
  async #ask(householdId, { key, deviceId, approverId, enrol, subjectId, areas, nowMs }) {
    for (const [id, request] of this.#requests) if (request.expiresAt <= nowMs) this.#requests.delete(id);
    for (const [requestId, request] of this.#requests) {
      if (request.key !== key || request.approverId !== approverId || request.state !== 'pending') continue;
      // The same ask again is the same request: nothing new on the phone.
      if (request.enrol === enrol && request.subjectId === subjectId && sameAreas(request.areas, areas)) {
        return { ok: true, requestId, expiresAt: request.expiresAt, again: true };
      }
      // Never re-bound: a different user or area supersedes it with a new
      // request, at most every PARENT_PHONE_SUPERSEDE_MS so switching users
      // cannot spam a phone.
      if (nowMs - request.raisedAt < PARENT_PHONE_SUPERSEDE_MS) {
        return { ok: false, reason: 'just-asked', retryInMs: request.raisedAt + PARENT_PHONE_SUPERSEDE_MS - nowMs };
      }
      this.#requests.set(requestId, { ...request, state: 'superseded' });
      try {
        await this.#phone.withdraw?.({ requestId, deviceId });
      } catch (error) {
        this.#log('warn', 'phone-withdraw-failed', { householdId, requestId, error: error.message });
      }
      this.#log('info', 'phone-superseded', { householdId, approverId, deviceId, requestId });
    }
    let raised;
    try {
      raised = await this.#phone.raise({ subjectId: approverId, deviceId, item: await this.#cardItem(householdId, { deviceId, enrol, subjectId, areas }) });
    } catch (error) {
      this.#log('error', 'phone-raise-failed', { householdId, approverId, deviceId, error: error.message });
      throw appError('The phone cannot be asked', 'PARENT_PHONE_UNAVAILABLE', 503);
    }
    if (!raised?.ok) {
      const code = raised?.code ?? 'UNKNOWN';
      this.#log('warn', 'phone-raise-refused', { householdId, approverId, deviceId, code });
      if (code === 'ALREADY_OPEN') return { ok: false, reason: 'already-open' };
      if (code === 'LIMIT_REACHED') return { ok: false, reason: 'limit' };
      throw appError('The phone cannot be asked', 'PARENT_PHONE_UNAVAILABLE', 503);
    }
    this.#requests.set(raised.requestId, {
      key, householdId, deviceId, approverId, enrol, subjectId, areas,
      raisedAt: nowMs, expiresAt: raised.expiresAt, state: 'pending', validUntil: null,
    });
    this.#log('info', 'phone-asked', { householdId, subjectId, approverId, deviceId, requestId: raised.requestId, enrol });
    return { ok: true, requestId: raised.requestId, expiresAt: raised.expiresAt };
  }

  /** What the phone card says: who and what ("Unlock Games for Sam on the piano"). */
  async #cardItem(householdId, { deviceId, enrol, subjectId, areas }) {
    if (enrol) return { contentId: `parent-unlock:${deviceId}:enrol`, label: 'Set up this phone for piano unlocks' };
    let name = subjectId;
    try { name = (await this.#directory.displayName?.(subjectId)) || subjectId; } catch { /* the id stands */ }
    const what = areas.includes('games') ? 'Unlock Games' : 'Lift the curfew';
    return { contentId: `parent-unlock:${deviceId}:${subjectId}:${areas.join('+')}`, label: `${what} for ${name} on the piano` };
  }

  /**
   * A lockout (not each wrong code) asks every parent with an enrolled phone, so a
   * parent can unlock from wherever they are. Queued after the attempt (the
   * kiosk's answer never waits on a phone) and never fails it. Rate-limited by
   * `#ask`: one outstanding ask per parent per kiosk.
   */
  #notifyLater(householdId, { subjectId, deviceId, areas }) {
    if (!this.#phone) return;
    this.#serial(householdId, async () => {
      const nowMs = this.#now();
      const key = `${householdId}|${deviceId}`;
      for (const approverId of await this.#parents(householdId)) {
        try {
          const capable = new Set(await this.#phone.devicesFor(approverId));
          const enrolled = (await this.#enrolments.list(householdId, approverId)).some((e) => capable.has(e.deviceId));
          if (!enrolled) continue;
          await this.#ask(householdId, { key, deviceId, approverId, enrol: false, subjectId, areas, nowMs });
        } catch (error) {
          this.#log('warn', 'phone-notify-failed', { householdId, approverId, deviceId, error: error.message });
        }
      }
    }).catch(() => { /* logged above */ });
  }

  /**
   * Approvals' handoff: a verified decision on request `requestId`, whose
   * subject is the approving parent and requester the kiosk. Unlocks only for a
   * request this class raised, pending and in time, for that parent and kiosk,
   * decided by that parent with the biometric key on an enrolled phone and key
   * (or, for an enrolment, enrols them). Used once.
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
      if (request.approverId !== subjectId || request.deviceId !== deviceId) return refuse('mismatch');
      if (approver?.userId !== request.approverId || approver?.biometric !== true) return refuse('not-the-parent');
      if (typeof approver.deviceId !== 'string' || typeof approver.keyId !== 'string') return refuse('no-proof');
      const capable = await this.#phone.devicesFor(request.approverId);
      if (!capable.includes(approver.deviceId)) return refuse('not-their-phone');
      if (request.enrol) {
        await this.#enrolments.add(householdId, { subjectId: request.approverId, deviceId: approver.deviceId, keyId: approver.keyId, enrolledAt: nowMs });
        this.#requests.set(requestId, { ...request, state: 'open' });
        this.#log('info', 'phone-enrolled', { householdId, parentId: request.approverId, phoneId: approver.deviceId, keyId: approver.keyId });
        return { ok: true };
      }
      const enrolled = await this.#enrolments.list(householdId, request.approverId);
      if (!enrolled.some((e) => e.deviceId === approver.deviceId && e.keyId === approver.keyId)) return refuse('not-enrolled');
      let opened;
      try {
        opened = await this.#open(householdId, { subjectId: request.subjectId, deviceId, areas: request.areas, method: 'phone', nowMs });
      } catch {
        return refuse('gate-unavailable');
      }
      this.#requests.set(requestId, { ...request, state: 'open', validUntil: opened.validUntil });
      // A parent proved themselves on their phone: the wrong codes before it no longer count.
      const gate = this.#gates.get(householdId);
      if (gate && (gate.failures || gate.lockedOutUntilMs)) {
        this.#gates.set(householdId, Object.freeze({ ...gate, failures: 0, lockedOutUntilMs: 0 }));
        this.#log('info', 'lockout-cleared', { householdId, requestId, approverId: request.approverId });
      }
      return { ok: true };
    });
  }

  /** The kiosk's poll: `{state: pending|open|refused|expired, validUntil?}`, only to the kiosk that asked. */
  phoneStatus(householdId, { requestId, deviceId } = {}) {
    const request = typeof requestId === 'string' ? this.#requests.get(requestId) : null;
    if (!request || request.householdId !== householdId || request.deviceId !== deviceId) {
      throw appError('No such request', 'NOT_FOUND', 404);
    }
    if (request.state === 'pending' && request.expiresAt <= this.#now()) return { state: 'expired' };
    return request.state === 'open' ? { state: 'open', validUntil: request.validUntil } : { state: request.state };
  }
}

export default ParentUnlocks;
