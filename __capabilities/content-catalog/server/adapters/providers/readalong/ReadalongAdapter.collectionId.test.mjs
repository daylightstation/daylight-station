import fs from 'fs';
import os from 'os';
import path from 'path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ReadalongAdapter } from './ReadalongAdapter.mjs';

afterEach(() => {
  vi.restoreAllMocks();
});

function adapter() {
  const store = fs.mkdtempSync(path.join(os.tmpdir(), 'readalong-id-'));
  fs.writeFileSync(path.join(store, 'keep.txt'), '');
  return new ReadalongAdapter({ dataPath: store, mediaPath: store });
}

describe.each([
  ['a parent segment', 'readalong:../poetry/x'],
  ['a backslash', 'readalong:poetry\\..\\secret/x'],
  ['dots inside', 'readalong:po..etry/x'],
])('a collection with %s is an invalid id', (_label, id) => {
  it('is refused without touching the filesystem', async () => {
    const stat = vi.spyOn(fs.promises, 'stat');
    const opendir = vi.spyOn(fs.promises, 'opendir');
    const readalong = adapter();
    expect(await readalong.getItem(id)).toBeNull();
    await expect(readalong.getItem(id, { strict: true })).rejects.toMatchObject({ code: 'invalid_id' });
    expect(stat).not.toHaveBeenCalled();
    expect(opendir).not.toHaveBeenCalled();
  });
});
