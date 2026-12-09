import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import yaml from 'js-yaml';
import { YamlSecretsProvider } from './YamlSecretsProvider.mjs';
import { EncryptedYamlSecretsProvider } from './EncryptedYamlSecretsProvider.mjs';
import { InfisicalOverlaySecretsProvider } from './InfisicalOverlaySecretsProvider.mjs';
import { encryptDocument } from './encryptedValues.mjs';
import { ISecretsProvider } from '#system/secrets/ISecretsProvider.mjs';
import { SecretsHandler } from '#system/secrets/SecretsHandler.mjs';
import { ConfigService } from '#system/config/ConfigService.mjs';
import { YamlAuthDatastore } from '../harvester/YamlAuthDatastore.mjs';

// I2: a token changed outside the process (a CLI refresh, a hand edit) must
// reach the harvesters without a restart; flush() answers what did not land (I1).

let root;
let dataDir;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'user-fresh-'));
  dataDir = path.join(root, 'data');
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

const writeYaml = (rel, obj) => {
  const full = path.join(dataDir, rel);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, yaml.dump(obj));
};

const serviceOver = (provider) => new ConfigService(
  { system: { defaultHouseholdId: 'default' }, households: { default: { head: 'alice' } } },
  new SecretsHandler(provider),
);

describe('readUserAuthFresh', () => {
  it('YamlSecretsProvider re-reads the one file and returns a copy', async () => {
    writeYaml('users/alice/auth/strava.yml', { refresh: 'old' });
    const provider = new YamlSecretsProvider(dataDir);
    await provider.initialize();
    writeYaml('users/alice/auth/strava.yml', { refresh: 'rotated-by-cli' });
    expect(provider.getUserAuth('alice', 'strava')).toEqual({ refresh: 'old' });
    const fresh = await provider.readUserAuthFresh('alice', 'strava');
    expect(fresh).toEqual({ refresh: 'rotated-by-cli' });
    fresh.refresh = 'mutated';
    expect(provider.getUserAuth('alice', 'strava')).toEqual({ refresh: 'rotated-by-cli' });
  });

  it('YamlSecretsProvider: a deleted file reads as null', async () => {
    writeYaml('users/alice/auth/strava.yml', { refresh: 'old' });
    const provider = new YamlSecretsProvider(dataDir);
    await provider.initialize();
    fs.rmSync(path.join(dataDir, 'users/alice/auth/strava.yml'));
    expect(await provider.readUserAuthFresh('alice', 'strava')).toBeNull();
  });

  it('EncryptedYamlSecretsProvider re-reads and decrypts the one file', async () => {
    const key = crypto.randomBytes(32);
    const rel = 'users/alice/auth/strava.yml';
    writeYaml(rel, encryptDocument(rel, { refresh: 'old' }, key));
    const provider = new EncryptedYamlSecretsProvider(dataDir, { keyConfig: { source: 'env', var: 'K' }, env: { K: key.toString('base64') } });
    await provider.initialize();
    writeYaml(rel, encryptDocument(rel, { refresh: 'rotated-by-cli' }, key));
    expect(await provider.readUserAuthFresh('alice', 'strava')).toEqual({ refresh: 'rotated-by-cli' });
    expect(provider.getUserAuth('alice', 'strava')).toEqual({ refresh: 'rotated-by-cli' });
  });

  it('the interface default answers from getUserAuth', async () => {
    class Memory extends ISecretsProvider { getUserAuth() { return { refresh: 'mem' }; } }
    expect(await new Memory().readUserAuthFresh('alice', 'strava')).toEqual({ refresh: 'mem' });
  });

  it('the Infisical overlay passes it to the file provider it wraps', async () => {
    writeYaml('users/alice/auth/strava.yml', { refresh: 'old' });
    const inner = new YamlSecretsProvider(dataDir);
    const overlay = new InfisicalOverlaySecretsProvider({
      inner, client: { getSecretValue: async () => '' }, mappings: {}, householdId: 'default', setTimer: () => null,
    });
    await overlay.initialize();
    writeYaml('users/alice/auth/strava.yml', { refresh: 'new' });
    expect(await overlay.readUserAuthFresh('alice', 'strava')).toEqual({ refresh: 'new' });
  });

  it('ConfigService.getUserAuthFresh goes through the handler (head of household by default)', async () => {
    writeYaml('users/alice/auth/strava.yml', { refresh: 'old' });
    const provider = new YamlSecretsProvider(dataDir);
    await provider.initialize();
    const configService = serviceOver(provider);
    writeYaml('users/alice/auth/strava.yml', { refresh: 'new' });
    expect(await configService.getUserAuthFresh('strava', 'alice')).toEqual({ refresh: 'new' });
    expect(configService.getUserAuth('strava', 'alice')).toEqual({ refresh: 'new' });
  });

  it('YamlAuthDatastore awaits an async userLoadAuth (harvesterIo)', async () => {
    const store = new YamlAuthDatastore({
      io: { userLoadAuth: async () => ({ refresh: 'fresh' }), userSaveAuth: () => {} }, logger: { warn: vi.fn() },
    });
    expect(await store.load('alice', 'strava')).toEqual({ refresh: 'fresh' });
    const failing = new YamlAuthDatastore({
      io: { userLoadAuth: async () => { throw new Error('boom'); }, userSaveAuth: () => {} }, logger: { warn: vi.fn() },
    });
    expect(await failing.load('alice', 'strava')).toBeNull();
  });
});

describe('flush result plumbing (I1, M11)', () => {
  it('ConfigService.flushSecrets returns the provider answer and passes timeoutMs', async () => {
    const flush = vi.fn(async () => ({ pending: 2 }));
    const provider = Object.assign(new YamlSecretsProvider(dataDir), { flush });
    const configService = serviceOver(provider);
    expect(await configService.flushSecrets({ timeoutMs: 5000 })).toEqual({ pending: 2 });
    expect(flush).toHaveBeenCalledWith({ timeoutMs: 5000 });
  });

  it('file providers report nothing pending', async () => {
    const provider = new YamlSecretsProvider(dataDir);
    await provider.initialize();
    expect(await serviceOver(provider).flushSecrets()).toEqual({ pending: 0 });
    expect(await new ConfigService({ system: {} }, null).flushSecrets()).toEqual({ pending: 0 });
  });
});
