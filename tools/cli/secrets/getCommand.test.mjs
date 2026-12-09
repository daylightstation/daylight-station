import { describe, it, expect } from 'vitest';
import { lookupSecret } from './getCommand.mjs';
import { ConfigService } from '#system/config/ConfigService.mjs';
import { SecretsHandler } from '#system/secrets/SecretsHandler.mjs';

const fakeSecrets = ({ value = null, state = 'ready' } = {}) => ({
  getSystemAuth: () => value,
  getHouseholdAuth: () => (value === null ? null : { token: value }),
  getUserAuth: () => (value === null ? null : { refresh: value }),
  getSecretsStatus: () => (state ? { state, lastCause: state === 'ready' ? null : 'TypeError ECONNREFUSED' } : null),
});

describe('secrets.cli get (M10)', () => {
  it('returns the value when found', () => {
    expect(lookupSecret(fakeSecrets({ value: 'v' }), ['household', 'plex', 'token'], {})).toEqual({ value: 'v' });
  });

  it('says not found when the store answered and has no such value', () => {
    expect(lookupSecret(fakeSecrets(), ['household', 'plex', 'token'], {})).toEqual({ error: 'not found: household plex token' });
  });

  it('says unavailable (not "not found") when Infisical is unreachable', () => {
    const out = lookupSecret(fakeSecrets({ state: 'unavailable' }), ['user', 'strava', 'refresh'], { user: 'alice' });
    expect(out.error).toMatch(/^unavailable: /);
    expect(out.error).toContain('TypeError ECONNREFUSED');
  });

  it('ConfigService.getSecretsStatus passes the provider status through (null for file providers)', () => {
    const svc = (provider) => new ConfigService({ system: {} }, new SecretsHandler(provider));
    expect(svc({ status: () => ({ state: 'unavailable' }) }).getSecretsStatus()).toEqual({ state: 'unavailable' });
    expect(svc({}).getSecretsStatus()).toBeNull();
  });
});
