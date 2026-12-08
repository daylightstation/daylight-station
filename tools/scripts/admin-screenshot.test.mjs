import { spawnSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import { EXIT_USAGE, missingEnv, parseArgs, parseShot, readTokenFile, resolveOutDir, scrub } from './admin-screenshot.mjs';

const script = fileURLToPath(new URL('./admin-screenshot.mjs', import.meta.url));
const repoRoot = path.resolve(path.dirname(script), '..', '..');

describe('shot arguments', () => {
  it('reads a name, a path and the default desktop viewport', () => {
    expect(parseShot('lists=/admin/content/lists/menus')).toEqual({
      name: 'lists',
      path: '/admin/content/lists/menus',
      viewport: { width: 1440, height: 900 },
    });
  });

  it('reads a phone viewport after @', () => {
    expect(parseShot('phone=/admin/content/lists/menus@390x844').viewport).toEqual({ width: 390, height: 844 });
  });

  it('rejects a shot without a path', () => {
    expect(() => parseShot('lists')).toThrow(/name=\/path/);
  });

  it('collects repeated shots and the capture options', () => {
    const options = parseArgs([
      '--out', '/tmp/shots', '--shot', 'a=/admin/a', '--shot', 'b=/admin/b@390x844',
      '--wait', '.lists-view', '--scroll-x', '600',
    ]);
    expect(options.shots.map((shot) => shot.name)).toEqual(['a', 'b']);
    expect(options.wait).toBe('.lists-view');
    expect(options.scrollX).toBe(600);
  });

  it('requires --out and a shot', () => {
    expect(() => parseArgs(['--shot', 'a=/admin'])).toThrow(/--out/);
    expect(() => parseArgs(['--out', '/tmp/x'])).toThrow(/--shot/);
  });
});

describe('output directory', () => {
  it('refuses a directory inside the repository', () => {
    expect(() => resolveOutDir(path.join(repoRoot, 'shots'), repoRoot)).toThrow(/outside the repository/);
    expect(() => resolveOutDir(repoRoot, repoRoot)).toThrow(/outside the repository/);
  });

  it('accepts a directory outside it', () => {
    const outside = path.join(os.tmpdir(), 'admin-shots');
    expect(resolveOutDir(outside, repoRoot)).toBe(outside);
  });
});

describe('credentials', () => {
  it('names the missing variables', () => {
    expect(missingEnv({ DAYLIGHT_BASE_URL: 'https://example.test' })).toEqual([
      'DAYLIGHT_ADMIN_TOKEN_FILE (or DAYLIGHT_AGENT_USERNAME and DAYLIGHT_AGENT_PASSWORD)',
    ]);
    expect(missingEnv({ DAYLIGHT_ADMIN_TOKEN_FILE: '/tmp/token' })).toEqual(['DAYLIGHT_BASE_URL']);
  });

  it('accepts a token file, or the login pair in its place', () => {
    expect(missingEnv({ DAYLIGHT_BASE_URL: 'x', DAYLIGHT_ADMIN_TOKEN_FILE: '/tmp/token' })).toEqual([]);
    expect(missingEnv({ DAYLIGHT_BASE_URL: 'x', DAYLIGHT_AGENT_USERNAME: 'a', DAYLIGHT_AGENT_PASSWORD: 'b' })).toEqual([]);
  });

  it('reads the token from its file and refuses an empty one', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'admin-shot-'));
    const file = path.join(dir, 'token');
    fs.writeFileSync(file, 'abc.def\n', { mode: 0o600 });
    expect(readTokenFile(file)).toBe('abc.def');
    fs.writeFileSync(file, '  \n');
    expect(() => readTokenFile(file)).toThrow(/empty/);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('scrubs secrets out of a message', () => {
    expect(scrub('bad token abc.def here', ['abc.def'])).toBe('bad token *** here');
  });

  it('exits 64 naming the missing variables, never their values', () => {
    const result = spawnSync(process.execPath, [script, '--out', os.tmpdir(), '--shot', 'a=/admin'], {
      env: { PATH: process.env.PATH, DAYLIGHT_BASE_URL: 'https://example.test', DAYLIGHT_AGENT_PASSWORD: 'secret-123' },
      encoding: 'utf8',
    });
    expect(result.status).toBe(EXIT_USAGE);
    expect(result.stderr).toContain('DAYLIGHT_ADMIN_TOKEN_FILE');
    expect(result.stderr).toContain('DAYLIGHT_AGENT_USERNAME');
    expect(result.stderr).not.toContain('secret-123');
    expect(result.stdout).toBe('');
  });
});
