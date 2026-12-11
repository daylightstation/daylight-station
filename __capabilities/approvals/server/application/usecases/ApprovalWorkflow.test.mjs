import { describe, expect, it } from 'vitest';
import { RAISE, buildWorkflow, fakeClock, proven } from './fixtures/fakes.mjs';
import { approvalActionId } from '../../domain/ApprovalActions.mjs';
import { T0 } from '../../domain/fixtures/approvalTypes.mjs';

const MIN = 60_000;
const approve = (terms = { minutes: 15 }) => ({ decision: 'approve', terms, message: null });
const deny = (message = null) => ({ decision: 'deny', terms: null, message });

describe('RaiseApprovalRequest', () => {
  it('records the request, asks the first approver on each capable device, and audits', async () => {
    const w = buildWorkflow();
    const raised = await w.raise.execute(RAISE);
    expect(raised).toMatchObject({ ok: true, status: 'pending', expiresAt: T0 + 20 * MIN });
    expect(w.cards).toHaveLength(1);
    expect(w.cards[0]).toMatchObject({ userId: 'user_1', deviceId: 'phone', subjectName: 'Kid Three', challenge: { id: 'c-1' } });
    expect(w.cards[0].challenge.subject).toBe(raised.requestId);
    expect(w.cards[0].challenge.ttlMs).toBe(20 * MIN);
    expect(w.audit.rows.map((r) => r.verb)).toEqual(['raise', 'notify']);
    expect((await w.store.get(raised.requestId)).notified).toEqual([expect.objectContaining({ userId: 'user_1', delivered: true })]);
  });

  it('refuses an unknown type, a stranger device or subject', async () => {
    const w = buildWorkflow();
    expect(await w.raise.execute({ ...RAISE, type: 'nope' })).toEqual({ ok: false, code: 'UNKNOWN_TYPE' });
    expect(await w.raise.execute({ ...RAISE, deviceId: 'phone' })).toEqual({ ok: false, code: 'REQUESTER_NOT_ALLOWED' });
    expect(await w.raise.execute({ ...RAISE, subjectId: 'user_1' })).toEqual({ ok: false, code: 'SUBJECT_NOT_ALLOWED' });
    expect(w.cards).toHaveLength(0);
  });

  it('holds one open request per subject and the daily limit', async () => {
    const w = buildWorkflow();
    const first = await w.raise.execute(RAISE);
    expect(await w.raise.execute(RAISE)).toEqual({ ok: false, code: 'ALREADY_OPEN' });
    expect((await w.raise.execute({ ...RAISE, subjectId: 'user_4' })).ok).toBe(true);
    await w.decide.execute({ actionId: approvalActionId(first.requestId, 'deny'), decision: deny(), actor: proven('user_1') });
    expect((await w.raise.execute(RAISE)).ok).toBe(true);
    w.clock.advance(21 * MIN);
    await w.expire.execute();
    expect((await w.raise.execute(RAISE)).ok).toBe(true);
    w.clock.advance(21 * MIN);
    await w.expire.execute();
    expect(await w.raise.execute(RAISE)).toEqual({ ok: false, code: 'LIMIT_REACHED' });
  });

  it('refuses a type whose grant would not reach its entitlement', async () => {
    const w = buildWorkflow({ refusal: 'claim_not_in_policy' });
    expect(await w.raise.execute(RAISE)).toEqual({ ok: false, code: 'TYPE_NOT_WIRED', reason: 'claim_not_in_policy' });
    expect(w.store.rows.size).toBe(0);
  });
});

describe('DecideApprovalRequest', () => {
  it('grants, publishes true with validUntil, dismisses cards and tells the requester', async () => {
    const w = buildWorkflow();
    const { requestId } = await w.raise.execute(RAISE);
    w.clock.advance(MIN);
    const result = await w.decide.execute({ actionId: approvalActionId(requestId, 'default'), decision: approve(), actor: proven('user_1') });
    expect(result).toEqual({ ok: true, status: 'granted' });
    expect(w.published).toEqual([expect.objectContaining({
      claimType: 'approvals.piano-games.granted', subjectId: 'user_3', value: true, validUntil: T0 + 16 * MIN,
      actor: { id: 'user_1', roles: ['parent'] }, evidenceRef: `approval:${requestId}`,
    })]);
    expect(w.dismissed).toEqual([{ userId: 'user_1', requestId }]);
    expect(w.announced).toEqual([expect.objectContaining({ requestId, status: 'granted', terms: { minutes: 15 }, message: null })]);
    expect(w.audit.rows.map((r) => r.verb)).toEqual(['raise', 'notify', 'decision', 'grant']);
    const decision = w.audit.rows.find((r) => r.verb === 'decision');
    expect(decision).toMatchObject({ userId: 'user_1', deviceId: 'phone', keyId: 'dev-1', biometric: false, decision: 'approve', terms: { minutes: 15 } });
  });

  it('denies with a message that reaches the requester but never the audit row', async () => {
    const w = buildWorkflow();
    const { requestId } = await w.raise.execute(RAISE);
    const result = await w.decide.execute({ actionId: approvalActionId(requestId, 'deny'), decision: deny('After dinner'), actor: proven('user_1') });
    expect(result).toEqual({ ok: true, status: 'denied' });
    expect(w.published).toEqual([]);
    expect(w.announced[0]).toMatchObject({ status: 'denied', message: 'After dinner' });
    expect(JSON.stringify(w.audit.rows)).not.toContain('After dinner');
    expect(w.audit.rows.find((r) => r.verb === 'decision').messageLength).toBe(12);
    expect((await w.get.execute(requestId)).request).toMatchObject({ status: 'denied', message: 'After dinner', decidedBy: ['Parent One'] });
  });

  it('refuses a second decision on a closed request (a replayed press)', async () => {
    const w = buildWorkflow();
    const { requestId } = await w.raise.execute(RAISE);
    const press = { actionId: approvalActionId(requestId, 'default'), decision: approve(), actor: proven('user_1') };
    expect((await w.decide.execute(press)).ok).toBe(true);
    expect(await w.decide.execute(press)).toEqual({ ok: false, code: 'ALREADY_DECIDED' });
    expect(w.published).toHaveLength(1);
  });

  it('refuses an approver who was not asked yet, and a device owner who is not an approver', async () => {
    const w = buildWorkflow();
    const { requestId } = await w.raise.execute(RAISE);
    expect(await w.decide.execute({ actionId: approvalActionId(requestId, 'default'), decision: approve(), actor: proven('user_2', { deviceId: 'phone2' }) }))
      .toEqual({ ok: false, code: 'NOT_AN_APPROVER' });
    expect(await w.decide.execute({ actionId: approvalActionId(requestId, 'default'), decision: approve(), actor: proven('user_3') }))
      .toEqual({ ok: false, code: 'NOT_AN_APPROVER' });
    expect(w.audit.rows.filter((r) => r.verb === 'decision-refused').map((r) => r.code)).toEqual(['NOT_AN_APPROVER', 'NOT_AN_APPROVER']);
  });

  it('refuses terms outside the conditions', async () => {
    const w = buildWorkflow();
    const { requestId } = await w.raise.execute(RAISE);
    expect(await w.decide.execute({ actionId: approvalActionId(requestId, 'custom'), decision: approve({ minutes: 240 }), actor: proven('user_1') }))
      .toEqual({ ok: false, code: 'TERMS_NOT_ALLOWED' });
    expect(await w.decide.execute({ actionId: approvalActionId(requestId, 'preset', '15m'), decision: approve({ minutes: 30 }), actor: proven('user_1') }))
      .toEqual({ ok: false, code: 'TERMS_NOT_ALLOWED' });
    expect(await w.decide.execute({ actionId: approvalActionId(requestId, 'preset', 'none'), decision: approve(), actor: proven('user_1') }))
      .toEqual({ ok: false, code: 'TERMS_NOT_ALLOWED' });
  });

  it('needs the biometric key on a high tier, asks only biometric-capable devices, and proofFor says so', async () => {
    const w = buildWorkflow({ overrides: { tier: 'high' } });
    const { requestId } = await w.raise.execute(RAISE);
    expect(w.cards.map((c) => c.deviceId)).toEqual(['phone']);
    expect(await w.decide.proofFor(approvalActionId(requestId, 'default')))
      .toEqual({ context: 'approval:decide', subject: requestId, needs: 'biometric' });
    expect(await w.decide.execute({ actionId: approvalActionId(requestId, 'default'), decision: approve(), actor: proven('user_1') }))
      .toEqual({ ok: false, code: 'BIOMETRIC_REQUIRED' });
    expect(await w.decide.execute({ actionId: approvalActionId(requestId, 'default'), decision: approve(), actor: proven('user_1', { biometric: true }) }))
      .toEqual({ ok: true, status: 'granted' });
  });

  it('asks only the device key for a deny, whatever the tier, and records it without the fingerprint', async () => {
    const w = buildWorkflow({ overrides: { tier: 'high' } });
    const { requestId } = await w.raise.execute(RAISE);
    expect(await w.decide.proofFor(approvalActionId(requestId, 'deny')))
      .toEqual({ context: 'approval:decide', subject: requestId, needs: 'device' });
    for (const via of ['default', 'custom']) expect((await w.decide.proofFor(approvalActionId(requestId, via))).needs).toBe('biometric');
    expect((await w.decide.proofFor(approvalActionId(requestId, 'preset', '15m'))).needs).toBe('biometric');
    // An unknown request: a deny still needs only the device key; anything else the strictest.
    expect((await w.decide.proofFor(approvalActionId('apr-ffffffffffffffff', 'deny'))).needs).toBe('device');

    expect(await w.decide.execute({ actionId: approvalActionId(requestId, 'deny'), decision: deny(), actor: proven('user_1') }))
      .toEqual({ ok: true, status: 'denied' });
    const stored = await w.store.get(requestId);
    expect(stored.decisions).toEqual([expect.objectContaining({ userId: 'user_1', decision: 'deny', biometric: false })]);
    expect(w.audit.rows.find((r) => r.verb === 'decision')).toMatchObject({ decision: 'deny', biometric: false });
  });

  it('asks for the low tier\'s device key on approve and deny', async () => {
    const w = buildWorkflow();
    const { requestId } = await w.raise.execute(RAISE);
    expect((await w.decide.proofFor(approvalActionId(requestId, 'default'))).needs).toBe('device');
    expect((await w.decide.proofFor(approvalActionId(requestId, 'deny'))).needs).toBe('device');
  });

  it('asks for the device key on a low tier and the biometric key to approve an unknown request', async () => {
    const w = buildWorkflow();
    const { requestId } = await w.raise.execute(RAISE);
    expect((await w.decide.proofFor(approvalActionId(requestId, 'deny'))).needs).toBe('device');
    expect((await w.decide.proofFor(approvalActionId('apr-ffffffffffffffff', 'default'))).needs).toBe('biometric');
    expect((await w.decide.proofFor(approvalActionId('apr-ffffffffffffffff', 'preset', '15m'))).needs).toBe('biometric');
    expect(await w.decide.proofFor('SOMETHING_ELSE')).toBeNull();
    expect(await w.decide.execute({ actionId: approvalActionId('apr-ffffffffffffffff', 'deny'), decision: deny(), actor: proven('user_1') }))
      .toEqual({ ok: false, code: 'REQUEST_UNKNOWN' });
  });

  it('answers REQUEST_EXPIRED after the expiry and closes the request', async () => {
    const w = buildWorkflow();
    const { requestId } = await w.raise.execute(RAISE);
    w.clock.advance(20 * MIN);
    expect(await w.decide.execute({ actionId: approvalActionId(requestId, 'default'), decision: approve(), actor: proven('user_1') }))
      .toEqual({ ok: false, code: 'REQUEST_EXPIRED' });
    expect((await w.store.get(requestId)).status).toBe('expired');
    expect(w.announced).toEqual([expect.objectContaining({ status: 'expired' })]);
  });
});

describe('quorum 2', () => {
  const devices = { user_1: { device: ['phone'] }, user_2: { device: ['phone2'] } };

  it('asks both at once, waits for both, and dismisses both cards', async () => {
    const w = buildWorkflow({ overrides: { quorum: 2 }, devices });
    const { requestId } = await w.raise.execute(RAISE);
    expect(w.cards.map((c) => [c.userId, c.deviceId])).toEqual([['user_1', 'phone'], ['user_2', 'phone2']]);
    expect(await w.decide.execute({ actionId: approvalActionId(requestId, 'default'), decision: approve(), actor: proven('user_1') }))
      .toEqual({ ok: true, status: 'pending' });
    expect(w.published).toEqual([]);
    expect(await w.decide.execute({ actionId: approvalActionId(requestId, 'default'), decision: approve(), actor: proven('user_2', { deviceId: 'phone2' }) }))
      .toEqual({ ok: true, status: 'granted' });
    expect(w.published).toHaveLength(1);
    expect(w.dismissed.map((d) => d.userId)).toEqual(['user_1', 'user_2']);
  });

  it('is not met by one approver deciding twice, and ends on either deny', async () => {
    const w = buildWorkflow({ overrides: { quorum: 2 }, devices });
    const { requestId } = await w.raise.execute(RAISE);
    await w.decide.execute({ actionId: approvalActionId(requestId, 'default'), decision: approve(), actor: proven('user_1') });
    expect(await w.decide.execute({ actionId: approvalActionId(requestId, 'preset', '15m'), decision: approve(), actor: proven('user_1') }))
      .toEqual({ ok: false, code: 'ALREADY_DECIDED' });
    expect((await w.store.get(requestId)).status).toBe('pending');
    expect(await w.decide.execute({ actionId: approvalActionId(requestId, 'deny'), decision: deny(), actor: proven('user_2', { deviceId: 'phone2' }) }))
      .toEqual({ ok: true, status: 'denied' });
    expect(w.published).toEqual([]);
  });
});

describe('EscalateApprovalRequests', () => {
  it('asks the next approver after escalate_after, with its own nonce', async () => {
    const w = buildWorkflow({ devices: { user_1: { device: ['phone'] }, user_2: { device: ['phone2'] } } });
    const { requestId } = await w.raise.execute(RAISE);
    w.clock.advance(4 * MIN);
    expect(await w.escalate.execute()).toEqual({ asked: 0 });
    w.clock.advance(MIN);
    expect(await w.escalate.execute()).toEqual({ asked: 1 });
    expect(w.cards.map((c) => [c.userId, c.challenge.id])).toEqual([['user_1', 'c-1'], ['user_2', 'c-2']]);
    expect(w.audit.rows.map((r) => r.verb)).toContain('escalation');
    expect(await w.decide.execute({ actionId: approvalActionId(requestId, 'default'), decision: approve(), actor: proven('user_2', { deviceId: 'phone2' }) }))
      .toEqual({ ok: true, status: 'granted' });
  });

  it('asks again an approver whose card no device took, a few times at most', async () => {
    const w = buildWorkflow({ delivered: false });
    await w.raise.execute(RAISE);
    for (let i = 0; i < 6; i += 1) { w.clock.advance(30_000); await w.escalate.execute(); }
    expect(w.cards.filter((c) => c.userId === 'user_1')).toHaveLength(5);
  });

  it('records an approver with no capable device as asked, so escalation still moves on', async () => {
    const w = buildWorkflow({ devices: { user_2: { device: ['phone2'] } } });
    await w.raise.execute(RAISE);
    expect(w.cards).toEqual([]);
    expect(w.audit.rows.find((r) => r.verb === 'notify')).toMatchObject({ userId: 'user_1', devices: 0, reason: 'no_capable_device' });
    w.clock.advance(5 * MIN);
    await w.escalate.execute();
    expect(w.cards.map((c) => c.userId)).toEqual(['user_2']);
  });

  it('resends every open card at boot with fresh nonces', async () => {
    const w = buildWorkflow();
    await w.raise.execute(RAISE);
    await w.escalate.execute({ resend: true });
    expect(w.cards.map((c) => c.challenge.id)).toEqual(['c-1', 'c-2']);
  });
});

describe('ExpireApprovalRequests', () => {
  it('expires an unanswered request as deny: no grant, the requester hears "expired"', async () => {
    const w = buildWorkflow();
    await w.raise.execute(RAISE);
    w.clock.advance(20 * MIN);
    expect(await w.expire.execute()).toEqual({ expired: 1, grantsEnded: 0 });
    expect(w.published).toEqual([]);
    expect(w.announced).toEqual([expect.objectContaining({ status: 'expired' })]);
    expect(w.dismissed).toHaveLength(1);
    expect(w.audit.rows.find((r) => r.verb === 'expiry')).toMatchObject({ outcome: 'expired' });
  });

  it('expires as approve with the default terms when on_expiry says so', async () => {
    const w = buildWorkflow({ overrides: { on_expiry: 'approve' } });
    await w.raise.execute(RAISE);
    w.clock.advance(20 * MIN);
    await w.expire.execute();
    expect(w.published).toEqual([expect.objectContaining({ value: true, validUntil: T0 + 35 * MIN, actor: null })]);
  });

  it('ends a grant at validUntil with false', async () => {
    const w = buildWorkflow();
    const { requestId } = await w.raise.execute(RAISE);
    await w.decide.execute({ actionId: approvalActionId(requestId, 'default'), decision: approve(), actor: proven('user_1') });
    w.clock.advance(14 * MIN);
    expect(await w.expire.execute()).toEqual({ expired: 0, grantsEnded: 0 });
    w.clock.advance(MIN);
    expect(await w.expire.execute()).toEqual({ expired: 0, grantsEnded: 1 });
    expect(w.published.map((p) => p.value)).toEqual([true, false]);
    expect(await w.expire.execute()).toEqual({ expired: 0, grantsEnded: 0 });
  });

  it('keeps a longer earlier grant when a shorter later one ends', async () => {
    const w = buildWorkflow({ overrides: { limits: { open_per_subject: 1, per_day: 5 } } });
    const first = await w.raise.execute(RAISE);
    await w.decide.execute({ actionId: approvalActionId(first.requestId, 'preset', 'today'), decision: approve({ until: 'end_of_day' }), actor: proven('user_1') });
    const second = await w.raise.execute(RAISE);
    await w.decide.execute({ actionId: approvalActionId(second.requestId, 'default'), decision: approve(), actor: proven('user_1') });
    w.clock.advance(15 * MIN);
    await w.expire.execute();
    const last = w.published[w.published.length - 1];
    expect(last).toMatchObject({ value: true, validUntil: Date.parse('2026-12-08T00:00:00-08:00'), evidenceRef: `approval:${first.requestId}` });
    expect(await w.grantsFor.execute({ subjectId: 'user_3', entitlement: 'piano.games' }))
      .toEqual([{ requestId: first.requestId, type: 'piano.extra-game-time', terms: { until: 'end_of_day' }, validUntil: '2026-12-08T08:00:00.000Z' }]);
  });
});

describe('PublishDailyBaselines', () => {
  it('publishes false for every subject once a day, and a live grant instead of false', async () => {
    const w = buildWorkflow({ clock: fakeClock(T0) });
    expect(await w.baselines.execute()).toMatchObject({ published: 2, skipped: false, day: '2026-12-07' });
    expect(w.published.map((p) => [p.subjectId, p.value])).toEqual([['user_3', false], ['user_4', false]]);
    expect(await w.baselines.execute()).toMatchObject({ skipped: true });
    const { requestId } = await w.raise.execute(RAISE);
    await w.decide.execute({ actionId: approvalActionId(requestId, 'preset', 'today'), decision: approve({ until: 'end_of_day' }), actor: proven('user_1') });
    w.published.length = 0;
    await w.baselines.execute({ force: true });
    expect(w.published.map((p) => [p.subjectId, p.value])).toEqual([['user_3', true], ['user_4', false]]);
    w.clock.set(Date.parse('2026-12-08T00:00:30-08:00'));
    await w.expire.execute();
    w.published.length = 0;
    expect(await w.baselines.execute()).toMatchObject({ day: '2026-12-08', published: 2 });
    expect(w.published.every((p) => p.value === false)).toBe(true);
  });
});
