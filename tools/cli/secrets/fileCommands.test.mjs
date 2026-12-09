import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import yaml from 'js-yaml';
import { keygen, encryptTree } from './fileCommands.mjs';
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
