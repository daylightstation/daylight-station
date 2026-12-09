// @vitest-environment node
// 2026-12-08: a talk series kept its progress in talk.yml (one file, no talk/
// folder). Listing the source read only a folder, so the queue saw no talk ever
// heard: a hand-off of the conference restarted the talk being heard at 0 s.
import { describe, test, expect, afterEach } from 'vitest';
import { mkdtempSync, rmSync, mkdirSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { YamlMediaProgressMemory } from './YamlMediaProgressMemory.mjs';

describe('YamlMediaProgressMemory.listSourceProgress', () => {
  let dir;
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  test('a source kept in one file lists that file', async () => {
    dir = mkdtempSync(join(tmpdir(), 'progress-source-file-'));
    writeFileSync(join(dir, 'talk.yml'), "talk:conf/25:\n  playhead: 459\n  duration: 842\n");
    const list = await new YamlMediaProgressMemory({ basePath: dir }).listSourceProgress('talk');
    expect(list.map((p) => [p.contentId, p.playhead])).toEqual([['talk:conf/25', 459]]);
  });

  test('a source with library files lists those, not a file of the same name beside them', async () => {
    dir = mkdtempSync(join(tmpdir(), 'progress-source-dir-'));
    mkdirSync(join(dir, 'plex'));
    writeFileSync(join(dir, 'plex', '5_music.yml'), "plex:1:\n  playhead: 30\n  duration: 200\n");
    writeFileSync(join(dir, 'plex.yml'), "plex:9:\n  playhead: 99\n  duration: 200\n");
    const list = await new YamlMediaProgressMemory({ basePath: dir }).listSourceProgress('plex');
    expect(list.map((p) => p.contentId)).toEqual(['plex:1']);
  });

  test('a source with neither lists nothing', async () => {
    dir = mkdtempSync(join(tmpdir(), 'progress-source-none-'));
    expect(await new YamlMediaProgressMemory({ basePath: dir }).listSourceProgress('talk')).toEqual([]);
  });
});
