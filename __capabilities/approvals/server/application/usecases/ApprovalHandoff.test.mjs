/**
 * A type the subject approves themself (`approvers: subject`) whose grant is
 * handed off (`grant: handoff`) instead of published as an approvals claim:
 * how a parent confirms on their own phone that it is them at a kiosk.
 */
import { describe, it, expect } from 'vitest';
import { buildWorkflow, proven } from './fixtures/fakes.mjs';
import { configDocument, HOUSEHOLD } from '../../domain/fixtures/approvalTypes.mjs';
import { parseApprovalConfig } from '../../domain/RequestType.mjs';

function presenceDocument(overrides = {}) {
  const document = configDocument();
  document.request_types['parent.presence'] = {
    label: 'open your profile', entitlement: 'piano.parent-unlock', grant: 'handoff',
    subjects: ['user_1', 'user_2'], requesters: ['piano'], approvers: 'subject', tier: 'high',
    expires_after: 'PT2M', limits: { open_per_subject: 1 }, deny_message: 'off',
    conditions: { default_terms: { minutes: 5 } },
    ...overrides,
  };
  return document;
}

const RAISE = Object.freeze({ type: 'parent.presence', subjectId: 'user_1', deviceId: 'piano' });
const approveId = (requestId) => `APPROVAL_${requestId}_APPROVE`;
const approve = { decision: 'approve', terms: { minutes: 5 } };

function rig(extra = {}) {
  const handed = [];
  const wf = buildWorkflow({
    document: presenceDocument(),
    devices: { user_1: { device: ['phone'], biometric: ['phone'] }, user_2: { device: ['phone2'], biometric: ['phone2'] } },
    handoffs: { 'piano.parent-unlock': async (grant) => { handed.push(grant); return { ok: true }; } },
    ...extra,
  });
  return { ...wf, handed };
}

describe('approvals config: approvers subject, grant handoff', () => {
  it('parses a self-approved handoff type without a claim type', () => {
    const parsed = parseApprovalConfig(presenceDocument(), HOUSEHOLD);
    expect(parsed.ok).toBe(true);
    const type = parsed.config.types.get('parent.presence');
    expect(type.handoff).toBe(true);
    expect(type.claimType).toBeNull();
    expect(type.ruleFor('user_2').approvers).toEqual(['user_2']);
  });

  it('refuses a claim type, a quorum above one or an escalation on such a type', () => {
    const parsed = parseApprovalConfig(presenceDocument({ claim_type: 'x.y', quorum: 2, escalate_after: 'PT1M' }), HOUSEHOLD);
    expect(parsed.ok).toBe(false);
    expect(parsed.errors.map((e) => e.path).sort()).toEqual([
      'request_types.parent.presence.claim_type', 'request_types.parent.presence.escalate_after', 'request_types.parent.presence.quorum',
    ]);
  });
});

describe('a self-approved handoff request', () => {
  it('asks only the subject, on their biometric-capable phone', async () => {
    const wf = rig();
    const raised = await wf.raise.execute(RAISE);
    expect(raised.ok).toBe(true);
    expect(wf.cards.map((c) => [c.userId, c.deviceId])).toEqual([['user_1', 'phone']]);
  });

  it('hands the grant off with what the phone proved, and publishes no claim', async () => {
    const wf = rig();
    const { requestId } = await wf.raise.execute(RAISE);
    expect(await wf.decide.proofFor(approveId(requestId))).toMatchObject({ needs: 'biometric', subject: requestId });
    const result = await wf.decide.execute({ actionId: approveId(requestId), decision: approve, actor: proven('user_1', { biometric: true }) });
    expect(result).toEqual({ ok: true, status: 'granted' });
    expect(wf.handed).toEqual([expect.objectContaining({
      requestId, subjectId: 'user_1', deviceId: 'piano',
      approver: { userId: 'user_1', deviceId: 'phone', keyId: 'bio-1', biometric: true },
    })]);
    expect(wf.published).toEqual([]);
    expect(wf.audit.rows.map((r) => r.verb)).toContain('handoff');
  });

  it('refuses the other parent and a press without the biometric key', async () => {
    const wf = rig();
    const { requestId } = await wf.raise.execute(RAISE);
    expect(await wf.decide.execute({ actionId: approveId(requestId), decision: approve, actor: proven('user_2', { biometric: true, deviceId: 'phone2' }) }))
      .toEqual({ ok: false, code: 'NOT_AN_APPROVER' });
    expect(await wf.decide.execute({ actionId: approveId(requestId), decision: approve, actor: proven('user_1') }))
      .toEqual({ ok: false, code: 'BIOMETRIC_REQUIRED' });
    expect(wf.handed).toEqual([]);
  });

  it('is single use and expires unhanded', async () => {
    const wf = rig();
    const { requestId } = await wf.raise.execute(RAISE);
    await wf.decide.execute({ actionId: approveId(requestId), decision: approve, actor: proven('user_1', { biometric: true }) });
    expect(await wf.decide.execute({ actionId: approveId(requestId), decision: approve, actor: proven('user_1', { biometric: true }) }))
      .toEqual({ ok: false, code: 'ALREADY_DECIDED' });
    expect(wf.handed).toHaveLength(1);

    const later = await wf.raise.execute(RAISE);
    wf.clock.advance(2 * 60_000);
    expect(await wf.decide.execute({ actionId: approveId(later.requestId), decision: approve, actor: proven('user_1', { biometric: true }) }))
      .toEqual({ ok: false, code: 'REQUEST_EXPIRED' });
    expect(wf.handed).toHaveLength(1);
  });

  it('the requesting kiosk withdraws an open request: the card goes, a later approve opens nothing', async () => {
    const wf = rig();
    const { requestId } = await wf.raise.execute(RAISE);
    expect(await wf.withdraw.execute({ requestId, deviceId: 'tablet' })).toEqual({ ok: false, code: 'NOT_THE_REQUESTER' });
    expect(await wf.withdraw.execute({ requestId, deviceId: 'piano' })).toEqual({ ok: true, status: 'withdrawn' });
    expect(wf.dismissed).toEqual([expect.objectContaining({ userId: 'user_1', requestId })]);
    expect(await wf.decide.execute({ actionId: approveId(requestId), decision: approve, actor: proven('user_1', { biometric: true }) }))
      .toEqual({ ok: false, code: 'ALREADY_DECIDED' });
    expect(wf.handed).toEqual([]);
    expect(await wf.withdraw.execute({ requestId, deviceId: 'piano' })).toEqual({ ok: false, code: 'ALREADY_DECIDED' });
    // One open per subject: a new request can be raised at once.
    expect((await wf.raise.execute(RAISE)).ok).toBe(true);
  });

  it('is not raised when no handoff is wired, and publishes no daily baseline', async () => {
    const wf = rig({ handoffs: {} });
    expect(await wf.raise.execute(RAISE)).toEqual({ ok: false, code: 'TYPE_NOT_WIRED', reason: 'handoff_not_wired' });
    await wf.baselines.execute({ force: true });
    expect(wf.published.every((p) => p.claimType === 'approvals.piano-games.granted')).toBe(true);
  });
});
