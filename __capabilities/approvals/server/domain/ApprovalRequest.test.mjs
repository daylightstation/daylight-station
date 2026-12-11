import { describe, expect, it } from 'vitest';
import { ApprovalRequest } from './ApprovalRequest.mjs';
import { T0, TZ, actor, pianoType } from './fixtures/approvalTypes.mjs';

const MIN = 60_000;
const ID = 'apr-0123456789abcdef';

const raise = (type = pianoType(), overrides = {}) => ApprovalRequest.raise({
  id: ID, type, subjectId: 'user_3', deviceId: 'piano', item: { contentId: 'piano-game:skyline', label: 'Skyline' }, nowMs: T0, ...overrides,
});
const asked = (request, users) => request.markNotified(users.map((userId) => ({ userId, delivered: true })), T0);
const approve = (terms = { minutes: 15 }) => ({ decision: 'approve', terms, message: null });

describe('ApprovalRequest', () => {
  it('raises pending with an expiry from the type, and refuses a stranger device or subject', () => {
    const request = raise();
    expect(request).toMatchObject({ status: 'pending', raisedAt: T0, expiresAt: T0 + 20 * MIN, subjectId: 'user_3' });
    expect(() => raise(pianoType(), { deviceId: 'phone' })).toThrow(expect.objectContaining({ code: 'REQUESTER_NOT_ALLOWED' }));
    expect(() => raise(pianoType(), { subjectId: 'user_1' })).toThrow(expect.objectContaining({ code: 'SUBJECT_NOT_ALLOWED' }));
  });

  it('asks the first approver, then the next after escalate_after', () => {
    const type = pianoType();
    const request = raise(type);
    expect(request.dueApprovers(type, T0)).toEqual(['user_1']);
    const once = asked(request, ['user_1']);
    expect(once.dueApprovers(type, T0 + 4 * MIN)).toEqual([]);
    expect(once.dueApprovers(type, T0 + 5 * MIN)).toEqual(['user_2']);
  });

  it('grants plain Approve with the default terms and computes validUntil', () => {
    const type = pianoType();
    const granted = asked(raise(type), ['user_1']).decide({
      type, actor: actor('user_1'), via: 'default', decision: approve(), nowMs: T0 + MIN, timezone: TZ,
    });
    expect(granted).toMatchObject({ status: 'granted', terms: { minutes: 15 }, validUntil: T0 + 16 * MIN, closedAt: T0 + MIN });
    expect(granted.grantLive(T0 + 10 * MIN)).toBe(true);
    expect(granted.grantLive(T0 + 16 * MIN)).toBe(false);
  });

  it('grants a preset only with its own terms, and Today until local midnight', () => {
    const type = pianoType();
    const request = asked(raise(type), ['user_1']);
    expect(() => request.decide({ type, actor: actor('user_1'), via: 'preset', presetId: 'today', decision: approve({ minutes: 60 }), nowMs: T0, timezone: TZ }))
      .toThrow(expect.objectContaining({ code: 'TERMS_NOT_ALLOWED' }));
    const today = request.decide({ type, actor: actor('user_1'), via: 'preset', presetId: 'today', decision: approve({ until: 'end_of_day' }), nowMs: T0, timezone: TZ });
    expect(today.validUntil).toBe(Date.parse('2026-12-08T00:00:00-08:00'));
  });

  it('refuses Approve with other terms and custom terms outside the conditions', () => {
    const type = pianoType();
    const request = asked(raise(type), ['user_1']);
    expect(() => request.decide({ type, actor: actor('user_1'), via: 'default', decision: approve({ minutes: 60 }), nowMs: T0, timezone: TZ }))
      .toThrow(expect.objectContaining({ code: 'TERMS_NOT_ALLOWED' }));
    expect(() => request.decide({ type, actor: actor('user_1'), via: 'custom', decision: approve({ minutes: 61 }), nowMs: T0, timezone: TZ }))
      .toThrow(expect.objectContaining({ code: 'TERMS_NOT_ALLOWED' }));
    const custom = request.decide({ type, actor: actor('user_1'), via: 'custom', decision: approve({ minutes: 45 }), nowMs: T0, timezone: TZ });
    expect(custom.validUntil).toBe(T0 + 45 * MIN);
  });

  it('denies with or without a message, as deny_message says', () => {
    const optional = pianoType();
    const request = asked(raise(optional), ['user_1']);
    const denied = request.decide({ type: optional, actor: actor('user_1'), via: 'deny', decision: { decision: 'deny', terms: null, message: '  Homework first ' }, nowMs: T0, timezone: TZ });
    expect(denied).toMatchObject({ status: 'denied', message: 'Homework first' });
    expect(denied.decisions[0].messageLength).toBe(14);
    const plain = request.decide({ type: optional, actor: actor('user_1'), via: 'deny', decision: { decision: 'deny', terms: null, message: null }, nowMs: T0, timezone: TZ });
    expect(plain.message).toBeNull();

    const required = pianoType({ deny_message: 'required' });
    expect(() => asked(raise(required), ['user_1']).decide({ type: required, actor: actor('user_1'), via: 'deny', decision: { decision: 'deny', message: '' }, nowMs: T0, timezone: TZ }))
      .toThrow(expect.objectContaining({ code: 'MESSAGE_REQUIRED' }));
    const off = pianoType({ deny_message: 'off' });
    expect(() => asked(raise(off), ['user_1']).decide({ type: off, actor: actor('user_1'), via: 'deny', decision: { decision: 'deny', message: 'no' }, nowMs: T0, timezone: TZ }))
      .toThrow(expect.objectContaining({ code: 'MESSAGE_NOT_ALLOWED' }));
    expect(() => request.decide({ type: optional, actor: actor('user_1'), via: 'deny', decision: { decision: 'deny', message: 'x'.repeat(201) }, nowMs: T0, timezone: TZ }))
      .toThrow(expect.objectContaining({ code: 'MESSAGE_INVALID' }));
  });

  it('refuses an approver who was not asked, a second decision, a closed and an expired request', () => {
    const type = pianoType();
    const request = asked(raise(type), ['user_1']);
    expect(() => request.decide({ type, actor: actor('user_2'), via: 'default', decision: approve(), nowMs: T0, timezone: TZ }))
      .toThrow(expect.objectContaining({ code: 'NOT_AN_APPROVER' }));
    expect(() => request.decide({ type, actor: actor('user_3'), via: 'default', decision: approve(), nowMs: T0, timezone: TZ }))
      .toThrow(expect.objectContaining({ code: 'NOT_AN_APPROVER' }));
    const granted = request.decide({ type, actor: actor('user_1'), via: 'default', decision: approve(), nowMs: T0, timezone: TZ });
    expect(() => granted.decide({ type, actor: actor('user_1'), via: 'deny', decision: { decision: 'deny' }, nowMs: T0, timezone: TZ }))
      .toThrow(expect.objectContaining({ code: 'ALREADY_DECIDED' }));
    expect(() => request.decide({ type, actor: actor('user_1'), via: 'default', decision: approve(), nowMs: T0 + 20 * MIN, timezone: TZ }))
      .toThrow(expect.objectContaining({ code: 'REQUEST_EXPIRED' }));
  });

  it('refuses a decision that does not match its action', () => {
    const type = pianoType();
    const request = asked(raise(type), ['user_1']);
    expect(() => request.decide({ type, actor: actor('user_1'), via: 'deny', decision: approve(), nowMs: T0, timezone: TZ }))
      .toThrow(expect.objectContaining({ code: 'DECISION_MISMATCH' }));
    expect(() => request.decide({ type, actor: actor('user_1'), via: 'default', decision: { ...approve(), message: 'hi' }, nowMs: T0, timezone: TZ }))
      .toThrow(expect.objectContaining({ code: 'MESSAGE_NOT_ALLOWED' }));
  });

  it('needs the biometric key on a high tier', () => {
    const type = pianoType({ tier: 'high' });
    const request = asked(raise(type), ['user_1']);
    expect(() => request.decide({ type, actor: actor('user_1'), via: 'default', decision: approve(), nowMs: T0, timezone: TZ }))
      .toThrow(expect.objectContaining({ code: 'BIOMETRIC_REQUIRED' }));
    expect(request.decide({ type, actor: actor('user_1', { biometric: true }), via: 'default', decision: approve(), nowMs: T0, timezone: TZ }).status).toBe('granted');
  });

  it('takes a deny on a high tier from the device key, recorded without the fingerprint', () => {
    const type = pianoType({ tier: 'high' });
    const request = asked(raise(type), ['user_1']);
    const denied = request.decide({ type, actor: actor('user_1'), via: 'deny', decision: { decision: 'deny', terms: null, message: null }, nowMs: T0, timezone: TZ });
    expect(denied.status).toBe('denied');
    expect(denied.decisions[0]).toMatchObject({ decision: 'deny', biometric: false });
  });

  it('with quorum 2 waits for both, grants the shorter terms, and either deny ends it', () => {
    const type = pianoType({ quorum: 2 });
    const request = asked(raise(type), ['user_1', 'user_2']);
    expect(request.dueApprovers(type, T0)).toEqual([]);
    const one = request.decide({ type, actor: actor('user_1'), via: 'preset', presetId: 'today', decision: approve({ until: 'end_of_day' }), nowMs: T0, timezone: TZ });
    expect(one.status).toBe('pending');
    const both = one.decide({ type, actor: actor('user_2', { deviceId: 'phone2' }), via: 'default', decision: approve(), nowMs: T0 + MIN, timezone: TZ });
    expect(both).toMatchObject({ status: 'granted', terms: { minutes: 15 }, validUntil: T0 + 16 * MIN });
    const denied = one.decide({ type, actor: actor('user_2'), via: 'deny', decision: { decision: 'deny' }, nowMs: T0 + MIN, timezone: TZ });
    expect(denied.status).toBe('denied');
    expect(request.decide({ type, actor: actor('user_1'), via: 'deny', decision: { decision: 'deny' }, nowMs: T0, timezone: TZ }).status).toBe('denied');
  });

  it('expires as on_expiry says', () => {
    const deny = pianoType();
    expect(raise(deny).expire(deny, T0 + 19 * MIN, TZ)).toBeNull();
    expect(raise(deny).expire(deny, T0 + 20 * MIN, TZ)).toMatchObject({ status: 'expired', closedAt: T0 + 20 * MIN });
    const approveOnExpiry = pianoType({ on_expiry: 'approve' });
    expect(raise(approveOnExpiry).expire(approveOnExpiry, T0 + 20 * MIN, TZ))
      .toMatchObject({ status: 'granted', terms: { minutes: 15 }, validUntil: T0 + 35 * MIN });
  });

  it('ends a grant once, at validUntil', () => {
    const type = pianoType();
    const granted = asked(raise(type), ['user_1']).decide({ type, actor: actor('user_1'), via: 'default', decision: approve(), nowMs: T0, timezone: TZ });
    expect(granted.endGrant(T0 + 14 * MIN)).toBeNull();
    const ended = granted.endGrant(T0 + 15 * MIN);
    expect(ended.grantEnded).toBe(true);
    expect(ended.endGrant(T0 + 16 * MIN)).toBeNull();
  });

  it('withdraws only while pending', () => {
    const request = raise();
    expect(request.withdraw(T0).status).toBe('withdrawn');
    expect(() => request.withdraw(T0).withdraw(T0)).toThrow(expect.objectContaining({ code: 'ALREADY_DECIDED' }));
  });
});
