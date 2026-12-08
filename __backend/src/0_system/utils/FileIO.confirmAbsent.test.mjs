import fs from 'fs';
import os from 'os';
import path from 'path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { confirmAbsent } from './FileIO.mjs';

let root;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'confirm-absent-'));
  fs.writeFileSync(path.join(root, 'present.yml'), 'title: x');
  fs.mkdirSync(path.join(root, 'songs'));
  fs.writeFileSync(path.join(root, 'songs', '0017-a-song.yml'), 'title: x');
});

afterEach(() => {
  vi.restoreAllMocks();
  fs.rmSync(root, { recursive: true, force: true });
});

describe('confirmAbsent', () => {
  it('proves absence when every candidate is missing under a healthy root', async () => {
    await expect(confirmAbsent({ roots: [root], paths: [path.join(root, 'gone.yml')] })).resolves.toBeUndefined();
  });

  it('cannot tell when a candidate exists (an unreadable or unsupported file)', async () => {
    const paths = [path.join(root, 'gone.yml'), path.join(root, 'present.yml')];
    await expect(confirmAbsent({ roots: [root], paths })).rejects.toMatchObject({ code: 'cannot_tell' });
  });

  it('cannot tell with no candidate to check', async () => {
    await expect(confirmAbsent({ roots: [root] })).rejects.toMatchObject({ code: 'cannot_tell' });
  });

  it('checks a numbered file by its prefix in its folder', async () => {
    const songs = path.join(root, 'songs');
    await expect(confirmAbsent({ roots: [root], prefixed: [{ dir: songs, prefix: '18', extensions: ['.yml'] }] }))
      .resolves.toBeUndefined();
    await expect(confirmAbsent({ roots: [root], prefixed: [{ dir: songs, prefix: '17', extensions: ['.yml'] }] }))
      .rejects.toMatchObject({ code: 'cannot_tell' });
  });
});

describe('confirmAbsent cost', () => {
  it('tells a root is not empty by reading one entry, never by listing it', async () => {
    for (let index = 0; index < 50; index += 1) fs.writeFileSync(path.join(root, `file-${index}`), '');
    const readdir = vi.spyOn(fs.promises, 'readdir');
    const readdirSync = vi.spyOn(fs, 'readdirSync');
    const opendir = vi.spyOn(fs.promises, 'opendir');
    await confirmAbsent({ roots: [root], paths: [path.join(root, 'gone.yml')] });
    expect(opendir).toHaveBeenCalledWith(root);
    expect(readdir).not.toHaveBeenCalledWith(root);
    expect(readdirSync).not.toHaveBeenCalled();
  });

  it('keeps a root\'s health for 30 s', async () => {
    const opendir = vi.spyOn(fs.promises, 'opendir');
    const now = vi.spyOn(Date, 'now').mockReturnValue(1_000_000);
    const where = { roots: [root], paths: [path.join(root, 'gone.yml')] };
    await confirmAbsent(where);
    now.mockReturnValue(1_000_000 + 29_000);
    await confirmAbsent(where);
    expect(opendir).toHaveBeenCalledTimes(1);
    now.mockReturnValue(1_000_000 + 31_000);
    await confirmAbsent(where);
    expect(opendir).toHaveBeenCalledTimes(2);
  });

  it('a check that hangs (a stuck mount) gives up as unreachable', async () => {
    vi.spyOn(fs.promises, 'stat').mockImplementation(() => new Promise(() => {}));
    const started = Date.now();
    await expect(confirmAbsent({ roots: [], paths: [path.join(root, 'gone.yml')] }, { timeoutMs: 50 }))
      .rejects.toMatchObject({ code: 'ETIMEDOUT' });
    expect(Date.now() - started).toBeLessThan(500);
  });
});

describe('confirmAbsent on a hung mount', () => {
  it('ten concurrent misses start one root check and no stats; the timeout is kept as the root\'s health', async () => {
    const opendir = vi.spyOn(fs.promises, 'opendir').mockImplementation(() => new Promise(() => {}));
    const stat = vi.spyOn(fs.promises, 'stat');
    const readdir = vi.spyOn(fs.promises, 'readdir');
    const where = { roots: [root], paths: [path.join(root, 'gone.yml')] };
    const misses = Array.from({ length: 10 }, () => confirmAbsent(where, { timeoutMs: 50 }));
    const answers = await Promise.allSettled(misses);
    expect(answers.every((answer) => answer.reason?.code === 'ETIMEDOUT')).toBe(true);
    expect(opendir).toHaveBeenCalledTimes(1);
    expect(stat).not.toHaveBeenCalled();
    expect(readdir).not.toHaveBeenCalled();
    // Recorded at the deadline: the next miss answers at once, with no new check.
    const started = Date.now();
    await expect(confirmAbsent(where, { timeoutMs: 5000 })).rejects.toMatchObject({ code: 'ETIMEDOUT' });
    expect(Date.now() - started).toBeLessThan(100);
    expect(opendir).toHaveBeenCalledTimes(1);
    expect(stat).not.toHaveBeenCalled();
  });
});
