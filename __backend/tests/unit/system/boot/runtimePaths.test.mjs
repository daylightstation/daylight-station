import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import path from 'node:path';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolveRuntimeDataPaths, SHADOW_MARKER } from '#system/boot/runtimePaths.mjs';

let root;
let marked;
let unmarked;

beforeAll(() => {
  root = mkdtempSync(path.join(tmpdir(), 'runtime-paths-'));
  marked = path.join(root, 'marked', 'data');
  unmarked = path.join(root, 'unmarked', 'data');
  mkdirSync(path.join(marked, 'system', 'config'), { recursive: true });
  mkdirSync(path.join(unmarked, 'system', 'config'), { recursive: true });
  writeFileSync(path.join(marked, SHADOW_MARKER), 'shadow: true\n');
});

afterAll(() => rmSync(root, { recursive: true, force: true }));

describe('resolveRuntimeDataPaths dataRoot', () => {
  it('a base path is the household tree, even with a marked data path beside it', () => {
    const paths = resolveRuntimeDataPaths({ isDocker: false, basePath: '/base', dataPath: marked });
    expect(paths.dataDir).toBe(path.join('/base', 'data'));
    expect(paths.dataRoot).toBe('household');
    expect(paths.configPaths.dataRoot).toBe('household');
  });

  it('a marked data path with no base path is a shadow tree read from that directory', () => {
    const paths = resolveRuntimeDataPaths({ isDocker: false, dataPath: marked });
    expect(paths).toMatchObject({ baseDir: path.dirname(marked), dataDir: marked, dataRoot: 'shadow' });
    expect(paths.configPaths).toMatchObject({ dataDir: marked, dataRoot: 'shadow', source: 'data-path' });
  });

  it('a data path without the marker is read, but as the household', () => {
    const paths = resolveRuntimeDataPaths({ isDocker: false, dataPath: unmarked });
    expect(paths).toMatchObject({ dataDir: unmarked, dataRoot: 'household' });
    expect(paths.configPaths.dataRoot).toBe('household');
  });

  it('an empty base path counts as unset', () => {
    expect(resolveRuntimeDataPaths({ isDocker: false, basePath: '', dataPath: marked }))
      .toMatchObject({ dataDir: marked, dataRoot: 'shadow' });
    expect(resolveRuntimeDataPaths({ isDocker: false, basePath: '', dataPath: unmarked }))
      .toMatchObject({ dataDir: unmarked, dataRoot: 'household' });
  });

  it('the container always reads its own tree as the household', () => {
    const paths = resolveRuntimeDataPaths({ isDocker: true, dataPath: marked });
    expect(paths).toMatchObject({ baseDir: '/usr/src/app', dataRoot: 'household' });
  });

  it('neither path set: nothing to start from', () => {
    expect(resolveRuntimeDataPaths({ isDocker: false })).toMatchObject({ baseDir: null, dataRoot: null });
  });
});
