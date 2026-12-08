import { describe, expect, it, vi } from 'vitest';
import { AuthorizeLocationDevice } from './AuthorizeLocationDevice.mjs';

function authorize({ bound = { phone: ['member'] }, tokens = { phone: 'secret' } } = {}) {
  return new AuthorizeLocationDevice({
    authorizer: {
      boundUsers: (key) => bound[key] ?? null,
      verifyToken: vi.fn((key, token) => (tokens[key] && tokens[key] === token ? true : 'wrong_token')),
    },
    logger: { warn: vi.fn() },
  });
}

describe('AuthorizeLocationDevice', () => {
  it('the bound phone with its own token, for its user', () => {
    expect(authorize().execute({ device: 'fleet:phone', token: 'secret', user: 'member' }))
      .toEqual({ ok: true, deviceKey: 'phone', user: 'member' });
  });

  it('nothing at all is 401; a token with no device is 403', () => {
    expect(authorize().execute({ device: null, token: null, user: 'member' })).toMatchObject({ ok: false, status: 401, reason: 'no_token' });
    expect(authorize().execute({ device: 'browser:abcd', token: 'secret', user: 'member' })).toMatchObject({ status: 403, reason: 'not_a_household_device' });
  });

  it('a device without a location binding is 403 before its token is looked at', () => {
    const use = authorize();
    expect(use.execute({ device: 'fleet:phone-emulator', token: 'secret', user: 'member' }))
      .toMatchObject({ status: 403, error: 'device_not_allowed', reason: 'no_location_binding' });
  });

  it('a wrong or missing token on a bound device is 401', () => {
    expect(authorize().execute({ device: 'fleet:phone', token: 'nope', user: 'member' })).toMatchObject({ status: 401, reason: 'wrong_token' });
    expect(authorize().execute({ device: 'fleet:phone', token: null, user: 'member' })).toMatchObject({ status: 401, reason: 'no_token' });
  });

  it('another user is 403', () => {
    expect(authorize().execute({ device: 'fleet:phone', token: 'secret', user: 'other' })).toMatchObject({ status: 403, reason: 'user_not_bound' });
    expect(authorize().execute({ device: 'fleet:phone', token: 'secret', user: null })).toMatchObject({ status: 403 });
  });

  it('a token check that throws is a refusal, not an error', () => {
    const use = new AuthorizeLocationDevice({
      authorizer: { boundUsers: () => ['member'], verifyToken: () => { throw new Error('boom'); } },
      logger: { warn() {} },
    });
    expect(use.execute({ device: 'fleet:phone', token: 'x', user: 'member' })).toMatchObject({ status: 401, reason: 'check_failed' });
  });
});
