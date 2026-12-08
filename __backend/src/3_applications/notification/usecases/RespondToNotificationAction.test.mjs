import { describe, it, expect, vi } from 'vitest';
import { RespondToNotificationAction } from './RespondToNotificationAction.mjs';

const input = { notificationId: 'n1', actionId: 'DONOW_APPROVE_7', reply: null, username: 'u' };
const handler = (prefix, result = { ok: true }) => ({ matches: id => id.startsWith(prefix), handle: vi.fn().mockResolvedValue(result) });

describe('RespondToNotificationAction', () => {
  it('runs the first handler that claims the action id', async () => {
    const a = handler('DONOW_'), b = handler('DONOW_APPROVE_');
    const uc = new RespondToNotificationAction({ handlers: [a, b] });
    expect(await uc.execute(input)).toEqual({ ok: true });
    expect(a.handle).toHaveBeenCalledWith(input);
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
    expect(allowPress).toHaveBeenCalledWith({ ...input, deviceId: 'phone', proof });
    expect(h.handle).toHaveBeenCalledWith({ ...input, actor });
  });
});
