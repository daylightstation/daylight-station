import { describe, it, expect, vi } from 'vitest';
import { RespondToNotificationAction } from './RespondToNotificationAction.mjs';

const input = { notificationId: 'n1', actionId: 'DONOW_APPROVE_7', reply: null, username: 'u' };
const handler = (prefix, result = { ok: true }) => ({ matches: id => id.startsWith(prefix), handle: vi.fn().mockResolvedValue(result) });

describe('RespondToNotificationAction', () => {
  it('runs the first handler that claims the action id', async () => {
    const a = handler('DONOW_'), b = handler('DONOW_APPROVE_');
    const uc = new RespondToNotificationAction({ handlers: [a, b] });
    expect(await uc.execute(input)).toEqual({ ok: true });
    expect(a.handle).toHaveBeenCalledWith({ ...input, decision: null });
    expect(b.handle).not.toHaveBeenCalled();
  });
  it('answers ACTION_UNKNOWN when no handler claims it', async () => {
    const logger = { warn: vi.fn() };
    const uc = new RespondToNotificationAction({ handlers: [handler('SUP_')], logger });
    expect(await uc.execute(input)).toEqual({ ok: false, code: 'ACTION_UNKNOWN' });
    expect(logger.warn).toHaveBeenCalledWith('notification.action.unknown', expect.objectContaining({ actionId: 'DONOW_APPROVE_7' }));
  });
  it('accepts handlers registered later', async () => {
    const uc = new RespondToNotificationAction();
    const a = handler('DONOW_');
    uc.register(a);
    expect((await uc.execute(input)).ok).toBe(true);
  });
  it('passes a handler refusal through', async () => {
    const uc = new RespondToNotificationAction({ handlers: [handler('DONOW_', { ok: false, code: 'ALREADY_DECIDED' })] });
    expect(await uc.execute(input)).toEqual({ ok: false, code: 'ALREADY_DECIDED' });
  });
});

describe('RespondToNotificationAction.register', () => {
  it('refuses something that is not an action handler', () => {
    expect(() => new RespondToNotificationAction().register({ handle() {} })).toThrow(/action handler/);
  });
});

describe('RespondToNotificationAction device auth seam', () => {
  it('refuses a press the device auth refuses, before any handler runs', async () => {
    const h = handler('DONOW_');
    const uc = new RespondToNotificationAction({ handlers: [h], deviceAuth: { allowPress: async () => ({ ok: false, code: 'NONCE_USED' }) } });
    expect(await uc.execute(input)).toEqual({ ok: false, code: 'DEVICE_UNAUTHORIZED', reason: 'NONCE_USED' });
    expect(h.handle).not.toHaveBeenCalled();
  });
  it('hands the proof to the device auth and the proven actor to the handler', async () => {
    const h = handler('DONOW_');
    const actor = { deviceId: 'phone', userId: 'u', keyId: 'device-1', biometric: false };
    const allowPress = vi.fn(async () => ({ ok: true, actor }));
    const uc = new RespondToNotificationAction({ handlers: [h], deviceAuth: { allowPress } });
    const proof = { keyId: 'device-1', nonceId: 'c-1', signedAt: '2026-12-08T10:00:00Z', signature: 'sig' };
    expect(await uc.execute({ ...input, deviceId: 'phone', proof })).toEqual({ ok: true });
    expect(allowPress).toHaveBeenCalledWith({ ...input, decision: null, deviceId: 'phone', proof }, null);
    expect(h.handle).toHaveBeenCalledWith({ ...input, decision: null, actor });
  });
});

describe('RespondToNotificationAction proof requirement', () => {
  const approvalPress = { notificationId: 'n1', actionId: 'APPROVAL_apr-1_APPROVE', deviceId: 'phone', proof: { keyId: 'k' },
    decision: { decision: 'approve', terms: { minutes: 15 }, message: null } };
  const approvals = (needs = 'device') => ({
    matches: id => id.startsWith('APPROVAL_'),
    requiredProof: vi.fn(async press => ({ context: 'approval:decide', subject: 'apr-1', needs, decision: press.decision })),
    handle: vi.fn(async () => ({ ok: true })),
  });

  it('asks the owning handler what the press must prove and hands that to the device auth', async () => {
    const h = approvals();
    const actor = { deviceId: 'phone', userId: 'u', keyId: 'k', biometric: false };
    const allowPress = vi.fn(async () => ({ ok: true, actor }));
    const uc = new RespondToNotificationAction({ handlers: [h], deviceAuth: { allowPress } });
    expect(await uc.execute(approvalPress)).toEqual({ ok: true });
    expect(allowPress.mock.calls[0][1]).toEqual({ context: 'approval:decide', subject: 'apr-1', needs: 'device', decision: approvalPress.decision });
    expect(h.handle).toHaveBeenCalledWith(expect.objectContaining({ actor, decision: approvalPress.decision }));
  });
  it('answers BIOMETRIC_REQUIRED when a device key signed where the fingerprint is needed', async () => {
    const h = approvals('biometric');
    const uc = new RespondToNotificationAction({ handlers: [h], deviceAuth: { allowPress: async () => ({ ok: false, code: 'KEY_PURPOSE' }) } });
    expect(await uc.execute(approvalPress)).toEqual({ ok: false, code: 'BIOMETRIC_REQUIRED' });
    expect(h.handle).not.toHaveBeenCalled();
  });
  it('never runs the handler without a proof', async () => {
    const h = approvals();
    const uc = new RespondToNotificationAction({ handlers: [h], deviceAuth: { allowPress: async () => ({ ok: false, code: 'PROOF_REQUIRED' }) } });
    expect(await uc.execute({ ...approvalPress, proof: null })).toEqual({ ok: false, code: 'DEVICE_UNAUTHORIZED', reason: 'PROOF_REQUIRED' });
    expect(h.handle).not.toHaveBeenCalled();
  });
});
