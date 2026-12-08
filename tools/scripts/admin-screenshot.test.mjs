import { spawnSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { EXIT_USAGE, missingEnv, parseArgs, parseShot, resolveOutDir, scrub } from './admin-screenshot.mjs';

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
      'DAYLIGHT_AGENT_USERNAME',
      'DAYLIGHT_AGENT_PASSWORD',
    ]);
  });

  it('scrubs secrets out of a message', () => {
    expect(scrub('bad password hunter2 and token abc.def', ['hunter2', 'abc.def'])).toBe('bad password *** and token ***');
  });

  it('exits 64 naming the variables, never their values, when one is missing', () => {
    const result = spawnSync(process.execPath, [script, '--out', os.tmpdir(), '--shot', 'a=/admin'], {
      env: { PATH: process.env.PATH, DAYLIGHT_AGENT_PASSWORD: 'secret-value-123' },
      encoding: 'utf8',
    });
    expect(result.status).toBe(EXIT_USAGE);
    expect(result.stderr).toContain('DAYLIGHT_BASE_URL');
    expect(result.stderr).toContain('DAYLIGHT_AGENT_USERNAME');
    expect(result.stderr).not.toContain('secret-value-123');
    expect(result.stdout).toBe('');
  });
});
