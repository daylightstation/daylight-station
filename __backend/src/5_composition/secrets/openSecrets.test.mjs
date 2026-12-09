import { describe, it, expect, afterEach } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { openSecrets } from './openSecrets.mjs';

describe('openSecrets', () => {
  let dir;
  afterEach(() => dir && fs.rmSync(dir, { recursive: true, force: true }));

  it('builds a ConfigService over the configured provider (not the process singleton)', async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'open-secrets-'));
    fs.mkdirSync(path.join(dir, 'household/auth'), { recursive: true });
    fs.mkdirSync(path.join(dir, 'users/alice'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'household/household.yml'), 'head: alice\nusers: [alice]\n');
    fs.writeFileSync(path.join(dir, 'users/alice/profile.yml'), 'username: alice\n');
    fs.writeFileSync(path.join(dir, 'household/auth/plex.yml'), 'token: abc\n');
    const a = await openSecrets({ dataDir: dir, env: {} });
    const b = await openSecrets({ dataDir: dir, env: {} });
    expect(a.getHouseholdAuth('plex')).toEqual({ token: 'abc' });
    expect(a).not.toBe(b);
  });
});
