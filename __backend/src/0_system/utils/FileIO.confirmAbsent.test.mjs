import fs from 'fs';
import os from 'os';
import path from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { confirmAbsent } from './FileIO.mjs';

let root;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'confirm-absent-'));
  fs.writeFileSync(path.join(root, 'present.yml'), 'title: x');
  fs.mkdirSync(path.join(root, 'songs'));
  fs.writeFileSync(path.join(root, 'songs', '0017-a-song.yml'), 'title: x');
});

afterEach(() => {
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
