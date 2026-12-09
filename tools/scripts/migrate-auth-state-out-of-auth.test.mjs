import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { planMigration, runMigration } from './migrate-auth-state-out-of-auth.mjs';

let root;
const w = (rel, text) => { fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); fs.writeFileSync(path.join(root, rel), text); };
const r = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
const exists = (rel) => fs.existsSync(path.join(root, rel));

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'auth-state-'));
  w('users/alice/auth/login.yml', 'password_hash: secret-a\n');
  w('users/bob/auth/login.yml', 'password_hash: secret-b\n');
  w('users/bob/auth/other.yml', 'token: keep\n');
  w('system/auth/sessions.yml', 'sessions: []\n');
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

describe('migrate-auth-state-out-of-auth', () => {
  it('dry run plans three copies and writes nothing', () => {
    const lines = [];
    const res = runMigration({ dataDir: root, apply: false, log: (l) => lines.push(l) });
    expect(res.planned).toBe(3);
    expect(res.copied).toBe(0);
    expect(exists('users/alice/account/login.yml')).toBe(false);
    expect(exists('system/state/auth-sessions.yml')).toBe(false);
    expect(lines.join('\n')).not.toContain('secret-a');
  });

  it('--apply copies files, leaves the old copy, never touches other auth files', () => {
    const lines = [];
    const res = runMigration({ dataDir: root, apply: true, log: (l) => lines.push(l) });
    expect(res.copied).toBe(3);
    expect(r('users/alice/account/login.yml')).toBe('password_hash: secret-a\n');
    expect(r('system/state/auth-sessions.yml')).toBe('sessions: []\n');
    expect(exists('users/alice/auth/login.yml')).toBe(true);
    expect(exists('users/bob/auth/other.yml')).toBe(true);
    expect(lines.join('\n')).toMatch(/old copy remains/);
    expect(lines.join('\n')).not.toContain('secret-');
  });

  it('is idempotent and refuses to overwrite a differing target', () => {
    runMigration({ dataDir: root, apply: true, log: () => {} });
    const again = runMigration({ dataDir: root, apply: true, log: () => {} });
    expect(again.copied).toBe(0);
    expect(again.alreadyDone).toBe(3);
    w('users/alice/account/login.yml', 'password_hash: different\n');
    const conflict = runMigration({ dataDir: root, apply: true, log: () => {} });
    expect(conflict.conflicts).toBe(1);
    expect(r('users/alice/account/login.yml')).toBe('password_hash: different\n');
  });

  it('planMigration ignores users without a legacy login file', () => {
    fs.mkdirSync(path.join(root, 'users/carol'), { recursive: true });
    expect(planMigration(root).map(p => p.from)).not.toContain('users/carol/auth/login.yml');
  });
});
