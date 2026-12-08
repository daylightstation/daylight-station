import { describe, it, expect, vi } from 'vitest';
import { InboxTokenPushDeviceAuth } from './InboxTokenPushDeviceAuth.mjs';

const TOKEN = 'tok-0123456789abcdef-secret';
const checkToken = (deviceId, presented) => (deviceId === 'phone' && presented === TOKEN ? true : 'wrong_token');
const ownerOf = (deviceId) => ({ phone: 'kc' }[deviceId] ?? null);
const spyLogger = () => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() });
const hello = (over = {}) => ({ type: 'push.hello', username: 'kc', deviceId: 'phone', token: TOKEN, ...over });

function logged(logger) {
  return JSON.stringify(Object.values(logger).flatMap(fn => fn.mock.calls));
}

describe('InboxTokenPushDeviceAuth.allowHello', () => {
  it('allows the device\'s own token from its owner', () => {
    expect(new InboxTokenPushDeviceAuth({ checkToken, ownerOf }).allowHello('c1', hello())).toBe(true);
  });
  it.each([
    ['a wrong token', hello({ token: 'nope' }), 'wrong_token'],
    ['no token', hello({ token: undefined }), 'no_token'],
    ['an empty token', hello({ token: '' }), 'no_token'],
    ['another user than the owner', hello({ username: 'someone' }), 'owner_mismatch'],
    ['no device id', hello({ deviceId: undefined }), 'no_device'],
  ])('refuses %s, logging the reason and never the token', (_name, message, reason) => {
    const logger = spyLogger();
    expect(new InboxTokenPushDeviceAuth({ checkToken, ownerOf, logger }).allowHello('c1', message)).toBe(false);
    expect(logger.warn).toHaveBeenCalledWith('notification.android.hello-unauthorized', expect.objectContaining({ reason }));
    expect(logged(logger)).not.toContain(TOKEN);
  });
  it('refuses a device with no owner in its config', () => {
    const logger = spyLogger();
    const auth = new InboxTokenPushDeviceAuth({ checkToken: () => true, ownerOf: () => null, logger });
    expect(auth.allowHello('c1', hello())).toBe(false);
    expect(logger.warn).toHaveBeenCalledWith('notification.android.hello-unauthorized', expect.objectContaining({ reason: 'no_owner' }));
  });
  it('passes the token check\'s own reason through', () => {
    const logger = spyLogger();
    const auth = new InboxTokenPushDeviceAuth({ checkToken: () => 'no_token_configured', ownerOf, logger });
    expect(auth.allowHello('c1', hello())).toBe(false);
    expect(logger.warn).toHaveBeenCalledWith('notification.android.hello-unauthorized', expect.objectContaining({ reason: 'no_token_configured' }));
  });
  it('fails closed without a token check', () => {
    expect(new InboxTokenPushDeviceAuth({ ownerOf }).allowHello('c1', hello())).toBe(false);
  });
  it('fails closed when the token check throws', () => {
    const logger = spyLogger();
    const auth = new InboxTokenPushDeviceAuth({ checkToken: () => { throw new Error(TOKEN); }, ownerOf, logger });
    expect(auth.allowHello('c1', hello())).toBe(false);
    expect(logged(logger)).not.toContain(TOKEN);
  });
});

describe('InboxTokenPushDeviceAuth.allowPress', () => {
  it('refuses every press: the inbox token never approves anything', () => {
    expect(new InboxTokenPushDeviceAuth({ checkToken, ownerOf }).allowPress({ notificationId: 'n', actionId: 'A', username: 'kc' })).toBe(false);
  });
});
