/**
 * StateGatesGrantPublisher: IGrantPublisher over the State Gates authenticated
 * ingress, as the `approvals` producer (the composition root binds the
 * principal; this adapter never sees it).
 *
 * One assertion slot per (claim type, subject): id `approval:<claimType>:<subject>`,
 * subject `{kind: learner}`, on the fixed period
 * `{kind: interval, id: approvals-current, startsAt: 0, endsAt: null}`. A gate
 * reads it with that literal period, so the grant counts inside whatever period
 * the entitlement is decided for (the piano's school-day interval). Each write
 * is a later source revision; validUntil ends a grant inside State Gates even if
 * the expiry tick is late.
 *
 * `refusal(type)` reads the active policy: the entitlement must exist, and its
 * gate (or a gate it references) must read the claim type from publisher
 * `approvals` on that period.
 *
 * @module approvals/adapters/StateGatesGrantPublisher
 */
import { IGrantPublisher } from '../application/ports/IGrantPublisher.mjs';

export const APPROVALS_PUBLISHER = 'approvals';
export const APPROVALS_PERIOD = Object.freeze({ kind: 'interval', id: 'approvals-current', startsAt: 0, endsAt: null });

/** Every node of a policy expression (the public definition's normalized form, or the YAML form). */
function* nodes(expression) {
  if (!expression || typeof expression !== 'object') return;
  yield expression;
  for (const value of Object.values(expression)) {
    if (Array.isArray(value)) for (const child of value) yield* nodes(child);
    else if (value && typeof value === 'object') yield* nodes(value);
  }
}

const claimTypeOf = (node) => node.claimTypeId ?? node.type ?? null;
const publisherOf = (node) => node.publisherId ?? node.publisher ?? null;
const referenceOf = (node) => (node.kind === 'reference' ? node.gateId : null) ?? node.reference?.gate ?? null;

export class StateGatesGrantPublisher extends IGrantPublisher {
  #observe; #getGates; #getEntitlements; #logger;
  #revisions = new Map();

  /**
   * @param {Object} deps
   * @param {(assertion: Object) => Promise<unknown>} deps.observe - the ingress, bound to the household and principal
   * @param {() => Promise<{definitions: Object[]}>} deps.getGates - the active gate definitions
   * @param {() => Promise<{definitions: Object[]}>} deps.getEntitlements - the active entitlement definitions
   * @param {Object} [deps.logger]
   */
  constructor({ observe, getGates, getEntitlements, logger = null }) {
    super();
    if (typeof observe !== 'function' || typeof getGates !== 'function' || typeof getEntitlements !== 'function') {
      throw new TypeError('StateGatesGrantPublisher requires observe, getGates and getEntitlements');
    }
    this.#observe = observe; this.#getGates = getGates; this.#getEntitlements = getEntitlements; this.#logger = logger;
  }

  #revision(assertionId, nowMs) {
    const next = Math.max(Math.max(1, Math.trunc(nowMs)), (this.#revisions.get(assertionId) ?? 0) + 1);
    this.#revisions.set(assertionId, next);
    return next;
  }

  async publish({ claimType, subjectId, value, nowMs, validUntil = null, actor = null, evidenceRef = null }) {
    const assertionId = `approval:${claimType}:${subjectId}`;
    await this.#observe({
      assertionId,
      claimTypeId: claimType,
      subject: { kind: 'learner', id: subjectId },
      period: APPROVALS_PERIOD,
      value: value === true,
      sourceRevision: this.#revision(assertionId, nowMs),
      observedAt: nowMs,
      validFrom: nowMs,
      ...(value === true && validUntil != null ? { validUntil } : {}),
      ...(actor ? { actor: { id: actor.id, kind: 'user', roles: [...(actor.roles ?? [])], authenticatedBy: 'device-trust' } } : {}),
      evidenceRef: evidenceRef ?? (value ? null : 'approvals:none'),
    });
  }

  async refusal({ claimType, entitlement }) {
    let gates;
    let entitlements;
    try {
      [gates, entitlements] = await Promise.all([this.#getGates(), this.#getEntitlements()]);
    } catch (error) {
      this.#logger?.warn?.('approvals.policy-unreadable', { error: error.message });
      return 'policy_unavailable';
    }
    const target = (entitlements?.definitions ?? []).find((d) => d.capabilityId === entitlement);
    if (!target) return 'entitlement_not_in_policy';
    const byId = new Map((gates?.definitions ?? []).map((g) => [g.id, g]));
    const seen = new Set();
    const reads = (gateId) => {
      if (seen.has(gateId)) return false;
      seen.add(gateId);
      const gate = byId.get(gateId);
      if (!gate) return false;
      for (const node of nodes(gate.expression)) {
        if (claimTypeOf(node) === claimType && publisherOf(node) === APPROVALS_PUBLISHER) return true;
        const referenced = referenceOf(node);
        if (referenced && reads(referenced)) return true;
      }
      return false;
    };
    return reads(target.gateId) ? null : 'claim_not_read_by_entitlement';
  }
}

export default StateGatesGrantPublisher;
