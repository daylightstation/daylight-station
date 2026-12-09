import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { loadAuthTree, authFilePath } from './authTree.mjs';

function write(root, rel, text) {
  const full = path.join(root, rel);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, text);
}

describe('loadAuthTree', () => {
  let dir;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'authtree-'));
    write(dir, 'system/secrets.yml', 'FLAT_KEY: one\n');
    write(dir, 'system/auth/openai.yml', 'api_key: sys\n');
    write(dir, 'system/auth/openai.example.yml', 'api_key: nope\n');
    write(dir, 'household/auth/plex.yml', 'token: hh\n');
    write(dir, 'household/auth/_backups/plex.yml', 'token: old\n');
    write(dir, 'household/auth/watchdog.json', '{"x":1}');
    write(dir, 'household-cabin/auth/plex.yml', 'token: cabin\n');
    write(dir, 'users/alice/auth/strava.yml', 'refresh: r1\n');
    write(dir, 'users/alice/auth/._strava.yml', 'garbage');
    write(dir, 'users/_test/auth/strava.yml', 'refresh: skip\n');
  });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  const readYaml = (rel) => {
    const text = fs.readFileSync(path.join(dir, rel), 'utf8');
    const [k, v] = text.trim().split(': ');
    return { [k]: v };
  };

  it('loads every scope and skips backups, examples, dotfiles and non-yaml', () => {
    const tree = loadAuthTree(dir, { readFile: readYaml });
    expect(tree.secrets).toEqual({ FLAT_KEY: 'one' });
    expect(tree.system).toEqual({ openai: { api_key: 'sys' } });
    expect(tree.households).toEqual({ default: { plex: { token: 'hh' } }, cabin: { plex: { token: 'cabin' } } });
    expect(tree.users).toEqual({ alice: { strava: { refresh: 'r1' } } });
    expect(tree.files.sort()).toEqual([
      'household-cabin/auth/plex.yml',
      'household/auth/plex.yml',
      'system/auth/openai.yml',
      'system/secrets.yml',
      'users/alice/auth/strava.yml',
    ]);
  });

  it('skips a file whose reader returns null', () => {
    const tree = loadAuthTree(dir, { readFile: (rel) => (rel.includes('plex') ? null : readYaml(rel)) });
    expect(tree.households).toEqual({});
    expect(tree.files).not.toContain('household/auth/plex.yml');
  });
});

describe('authFilePath', () => {
  it('maps each scope to its relative path', () => {
    expect(authFilePath('user', { username: 'u', service: 'strava' })).toBe('users/u/auth/strava.yml');
    expect(authFilePath('household', { householdId: 'default', service: 'plex' })).toBe('household/auth/plex.yml');
    expect(authFilePath('household', { householdId: 'cabin', service: 'plex' })).toBe('household-cabin/auth/plex.yml');
    expect(authFilePath('system', { service: 'openai' })).toBe('system/auth/openai.yml');
    expect(authFilePath('secrets')).toBe('system/secrets.yml');
  });
});
