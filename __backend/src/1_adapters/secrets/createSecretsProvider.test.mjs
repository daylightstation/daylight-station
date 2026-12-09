import { describe, it, expect, afterEach } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { resolveInfisicalSettings } from './createSecretsProvider.mjs';

const BASE_ENV = {
  INFISICAL_DOMAIN: 'https://secrets.example.test',
  INFISICAL_CLIENT_ID: 'cid',
  INFISICAL_PROJECT_ID: 'proj',
};

describe('resolveInfisicalSettings — client secret from a file', () => {
  let tmp;
  afterEach(() => tmp && fs.rmSync(tmp, { recursive: true, force: true }));

  it('reads INFISICAL_CLIENT_SECRET_FILE (trimmed)', () => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'inf-secret-'));
    const file = path.join(tmp, 'client-secret');
    fs.writeFileSync(file, 'the-secret\n');
    const r = resolveInfisicalSettings({ ...BASE_ENV, INFISICAL_CLIENT_SECRET_FILE: file }, {}, { dataDir: path.join(tmp, 'data') });
    expect(r.configured).toBe(true);
    expect(r.settings.clientSecret).toBe('the-secret');
  });

  it('refuses a secret file inside the data folder', () => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'inf-secret-'));
    const dataDir = path.join(tmp, 'data');
    fs.mkdirSync(path.join(dataDir, 'system'), { recursive: true });
    const file = path.join(dataDir, 'system', 'client-secret');
    fs.writeFileSync(file, 'the-secret');
    const r = resolveInfisicalSettings({ ...BASE_ENV, INFISICAL_CLIENT_SECRET_FILE: file }, {}, { dataDir });
    expect(r.configured).toBe(false);
    expect(r.invalid).toContain('INFISICAL_CLIENT_SECRET_FILE');
  });

  it('an unreadable secret file is reported by variable name only', () => {
    const r = resolveInfisicalSettings({ ...BASE_ENV, INFISICAL_CLIENT_SECRET_FILE: '/nonexistent/x' }, {}, { dataDir: '/tmp/data' });
    expect(r.configured).toBe(false);
    expect(r.invalid).toEqual(['INFISICAL_CLIENT_SECRET_FILE']);
  });

  it('INFISICAL_CLIENT_SECRET in the environment still works', () => {
    const r = resolveInfisicalSettings({ ...BASE_ENV, INFISICAL_CLIENT_SECRET: 's' }, {}, { dataDir: '/tmp/data' });
    expect(r.configured).toBe(true);
    expect(r.settings.clientSecret).toBe('s');
  });
});
