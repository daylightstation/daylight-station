/**
 * ApprovalSteps: the steps the approval use cases share. Asking approvers (one
 * card per approver device, each with its own single-use nonce), closing a
 * request (cards away, grant evidence, the requester told), keeping the State
 * Gates slot in step with the live grants, the audit row and its log event.
 *
 * @module approvals/application/services/ApprovalSteps
 */

/** An approver whose card no device took is asked again on later ticks, this many times in all. */
export const MAX_NOTIFY_ATTEMPTS = 5;

export class ApprovalSteps {
  #store; #config; #notifier; #grants; #directory; #challenges; #audit; #clock; #logger; #handoffs;

  constructor({ store, config, notifier, grants, directory, challenges, audit, clock, handoffs = {}, logger = null }) {
    if (!store || !config || !notifier || !grants || !directory || !challenges || !audit || !clock) {
      throw new TypeError('ApprovalSteps requires store, config, notifier, grants, directory, challenges, audit and clock');
    }
    this.#store = store; this.#config = config; this.#notifier = notifier; this.#grants = grants; this.#directory = directory;
    this.#challenges = challenges; this.#audit = audit; this.#clock = clock; this.#logger = logger;
    this.#handoffs = handoffs ?? {};
  }

  /** The handoff a `grant: handoff` type's grants go to (keyed by its entitlement), or null when none is wired. */
  handoffFor(type) {
    const handoff = type.handoff ? this.#handoffs[type.entitlement] : null;
    return typeof handoff === 'function' ? handoff : null;
  }

  get clock() { return this.#clock; }

  /**
   * Asks the approvers now due, and again any earlier one whose card no device
   * took (or, with `resend`, every one asked so far: after a restart their nonces
   * are gone). Answers the request with the asks recorded.
   */
  async askDue(request, type, { resend = false } = {}) {
    if (!request.open) return request;
    const nowMs = this.#clock.nowMs();
    const due = request.dueApprovers(type, nowMs);
    const again = request.notified
      .filter((n) => resend || (!n.delivered && n.attempts < MAX_NOTIFY_ATTEMPTS))
      .map((n) => n.userId);
    const targets = [...new Set([...due, ...again])];
    if (!targets.length) return request;
    const subjectName = this.#directory.displayName(request.subjectId);
    const entries = [];
    for (const userId of targets) {
      const devices = await this.#directory.devicesFor(userId, type.proofStrength);
      let delivered = false;
      const transports = [];
      for (const deviceId of devices) {
        const challenge = this.#challenges.issue({ deviceId, subject: request.id, ttlMs: Math.max(1000, request.expiresAt - nowMs) });
        if (!challenge) continue;
        const result = await this.#notifier.notifyApprover({ request, type, userId, deviceId, challenge, subjectName });
        delivered = delivered || result.delivered === true;
        transports.push(result.transport ?? null);
      }
      entries.push({ userId, delivered });
      const escalation = due.includes(userId) && request.notified.length > 0;
      if (escalation) await this.record('escalation', request, { userId, step: request.notified.length });
      await this.record('notify', request, {
        userId, devices: devices.length, delivered, transport: transports.find(Boolean) ?? null,
        reason: devices.length ? null : 'no_capable_device', again: !due.includes(userId),
      });
    }
    return request.markNotified(entries, nowMs);
  }

  /**
   * After a request closed: its cards are taken away, a grant becomes evidence,
   * and the requester is told.
   */
  async closed(request, type) {
    for (const { userId } of request.notified) {
      try {
        await this.#notifier.dismiss({ userId, requestId: request.id });
      } catch (error) {
        this.#logger?.warn?.('approvals.dismiss-failed', { requestId: request.id, userId, error: error.message });
      }
    }
    if (request.status === 'granted' && type.handoff) await this.#handOff(request, type);
    else if (request.status === 'granted') await this.syncGrant(type, request.subjectId);
    this.#notifier.announce({
      requestId: request.id, typeId: request.typeId, subjectId: request.subjectId, deviceId: request.deviceId,
      status: request.status, terms: request.terms, validUntil: request.validUntil, message: request.message,
    });
  }

  /**
   * Publishes the subject's slot for the type's claim: true until the latest live
   * grant's end, or false when none is live.
   */
  async syncGrant(type, subjectId) {
    if (type.handoff) return;
    const nowMs = this.#clock.nowMs();
    const live = (await this.#store.list())
      .filter((r) => r.subjectId === subjectId && r.grantLive(nowMs) && this.#claimOf(r, type));
    const latest = live.reduce((best, r) => (!best || r.validUntil > best.validUntil ? r : best), null);
    if (!latest) {
      await this.#grants.publish({ claimType: type.claimType, subjectId, value: false, nowMs });
      await this.record('grant-end', { id: null, typeId: type.id, subjectId }, {});
      return;
    }
    const approver = latest.closingDecision?.userId ?? null;
    await this.#grants.publish({
      claimType: type.claimType, subjectId, value: true, nowMs, validUntil: latest.validUntil,
      actor: approver ? { id: approver, roles: ['parent'] } : null, evidenceRef: `approval:${latest.id}`,
    });
    await this.record('grant', latest, { validUntil: latest.validUntil, approver });
  }

  /**
   * A handoff type's grant goes, once, to its handoff with exactly what the
   * approver's device proved. A missing or failing handoff opens nothing.
   */
  async #handOff(request, type) {
    const handoff = this.handoffFor(type);
    const decision = request.closingDecision;
    if (!handoff || !decision) {
      await this.record('handoff-refused', request, { reason: handoff ? 'no_decision' : 'not_wired' });
      return;
    }
    try {
      const result = await handoff({
        requestId: request.id, typeId: type.id, subjectId: request.subjectId, deviceId: request.deviceId,
        validUntil: request.validUntil,
        approver: { userId: decision.userId, deviceId: decision.deviceId, keyId: decision.keyId, biometric: decision.biometric === true },
      });
      await this.record('handoff', request, { accepted: result?.ok === true, reason: result?.reason ?? null });
    } catch (error) {
      this.#logger?.error?.('approvals.handoff-failed', { requestId: request.id, error: error.message });
      await this.record('handoff-refused', request, { reason: 'failed' });
    }
  }

  /** Grants of every type that publishes the same claim share the slot. */
  #claimOf(request, type) {
    if (request.typeId === type.id) return true;
    return this.#config.current().types.get(request.typeId)?.claimType === type.claimType;
  }

  /** One audit row and one `approvals.<verb>` log event. Never message text. */
  async record(verb, request, fields = {}) {
    const row = {
      at: this.#clock.nowMs(), verb, requestId: request.id ?? null, typeId: request.typeId ?? null,
      subjectId: request.subjectId ?? null, ...fields,
    };
    this.#logger?.info?.(`approvals.${verb}`, row);
    try {
      await this.#audit.append(row);
    } catch (error) {
      this.#logger?.error?.('approvals.audit-failed', { verb, requestId: row.requestId, error: error.message });
    }
  }
}

export default ApprovalSteps;
