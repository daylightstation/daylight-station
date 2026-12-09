import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import yaml from 'js-yaml';
import { keygen, encryptTree, decryptTree } from './fileCommands.mjs';
import { EncryptedYamlSecretsProvider } from '#adapters/secrets/EncryptedYamlSecretsProvider.mjs';

let root;
let dataDir;
const write = (rel, obj) => {
  const full = path.join(dataDir, rel);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, yaml.dump(obj));
};

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'secrets-cli-'));
  dataDir = path.join(root, 'data');
  write('household/auth/plex.yml', { token: 'plex-plain-token' });
  write('household/auth/_backups/plex.yml', { token: 'old' });
  write('users/alice/auth/strava.yml', { refresh: 'r', expires_at: 7 });
  write('system/secrets.yml', { FLAT: 'f' });
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

describe('keygen', () => {
  it('makes a fresh 32-byte base64 key', () => {
    const k = keygen();
    expect(Buffer.from(k, 'base64')).toHaveLength(32);
    expect(keygen()).not.toBe(k);
  });
});

describe('encryptTree', () => {
  it('dry run lists plain files and backup folders and changes nothing', () => {
    const before = fs.readFileSync(path.join(dataDir, 'household/auth/plex.yml'), 'utf8');
    const out = encryptTree({ dataDir, key: Buffer.from(keygen(), 'base64'), apply: false });
    expect(out.files.sort()).toEqual(['household/auth/plex.yml', 'system/secrets.yml', 'users/alice/auth/strava.yml']);
    expect(out.backups).toEqual(['household/auth/_backups']);
    expect(fs.readFileSync(path.join(dataDir, 'household/auth/plex.yml'), 'utf8')).toBe(before);
  });

  it('--apply encrypts in place; the provider reads the same values back', async () => {
    const keyB64 = keygen();
    encryptTree({ dataDir, key: Buffer.from(keyB64, 'base64'), apply: true });
    expect(fs.readFileSync(path.join(dataDir, 'household/auth/plex.yml'), 'utf8')).not.toContain('plex-plain-token');
    const p = new EncryptedYamlSecretsProvider(dataDir, { keyConfig: { source: 'env', var: 'K' }, env: { K: keyB64 } });
    await p.initialize();
    expect(p.getHouseholdAuth('default', 'plex')).toEqual({ token: 'plex-plain-token' });
    expect(p.getUserAuth('alice', 'strava')).toEqual({ refresh: 'r', expires_at: 7 });
    expect(p.getSecret('FLAT')).toBe('f');
  });

  it('is idempotent: an encrypted file is not listed again', () => {
    const key = Buffer.from(keygen(), 'base64');
    encryptTree({ dataDir, key, apply: true });
    expect(encryptTree({ dataDir, key, apply: false }).files).toEqual([]);
  });
});

describe('app state is never encrypted (I9)', () => {
  it('encryptTree_skips_login_and_sessions', () => {
    write('users/alice/auth/login.yml', { password_hash: 'h' });
    write('system/auth/sessions.yml', { sessions: [] });
    const key = Buffer.from(keygen(), 'base64');
    const out = encryptTree({ dataDir, key, apply: true });
    expect(out.files).not.toContain('users/alice/auth/login.yml');
    expect(out.files).not.toContain('system/auth/sessions.yml');
    expect(yaml.load(fs.readFileSync(path.join(dataDir, 'users/alice/auth/login.yml'), 'utf8'))).toEqual({ password_hash: 'h' });
  });

  it('encryptTree_keeps_a_0600_file_at_0600 (M4)', () => {
    fs.chmodSync(path.join(dataDir, 'household/auth/plex.yml'), 0o600);
    encryptTree({ dataDir, key: Buffer.from(keygen(), 'base64'), apply: true });
    expect(fs.statSync(path.join(dataDir, 'household/auth/plex.yml')).mode & 0o777).toBe(0o600);
  });
});

describe('decryptTree (I9)', () => {
  it('round-trips an encrypted tree back to plain values; dry run changes nothing', () => {
    const key = Buffer.from(keygen(), 'base64');
    encryptTree({ dataDir, key, apply: true });
    const encrypted = fs.readFileSync(path.join(dataDir, 'household/auth/plex.yml'), 'utf8');
    const dry = decryptTree({ dataDir, key, apply: false });
    expect(dry.files.sort()).toEqual(['household/auth/plex.yml', 'system/secrets.yml', 'users/alice/auth/strava.yml']);
    expect(fs.readFileSync(path.join(dataDir, 'household/auth/plex.yml'), 'utf8')).toBe(encrypted);
    decryptTree({ dataDir, key, apply: true });
    expect(yaml.load(fs.readFileSync(path.join(dataDir, 'household/auth/plex.yml'), 'utf8'))).toEqual({ token: 'plex-plain-token' });
    expect(yaml.load(fs.readFileSync(path.join(dataDir, 'users/alice/auth/strava.yml'), 'utf8'))).toEqual({ refresh: 'r', expires_at: 7 });
  });

  it('refuses unless the key id matches every file, and writes nothing', () => {
    const key = Buffer.from(keygen(), 'base64');
    encryptTree({ dataDir, key, apply: true });
    const other = Buffer.from(keygen(), 'base64');
    write('household/auth/immich.yml', { key: 'k' });
    encryptTree({ dataDir, key: other, apply: true }); // only the new plain file gets the other key
    const before = fs.readFileSync(path.join(dataDir, 'household/auth/plex.yml'), 'utf8');
    expect(() => decryptTree({ dataDir, key, apply: true })).toThrow(/household\/auth\/immich\.yml/);
    expect(fs.readFileSync(path.join(dataDir, 'household/auth/plex.yml'), 'utf8')).toBe(before);
  });
});
