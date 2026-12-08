import { describe, it, expect } from 'vitest';
import path from 'node:path';
import { resolveRuntimeDataPaths } from '#system/boot/runtimePaths.mjs';

describe('resolveRuntimeDataPaths dataRoot', () => {
  it('a base path is the household tree, even with a data path beside it', () => {
    const paths = resolveRuntimeDataPaths({ isDocker: false, basePath: '/base', dataPath: '/shadow/data' });
    expect(paths.dataDir).toBe(path.join('/base', 'data'));
    expect(paths.dataRoot).toBe('household');
    expect(paths.configPaths.dataRoot).toBe('household');
  });

  it('a data path with no base path is a shadow tree read from that directory', () => {
    const paths = resolveRuntimeDataPaths({ isDocker: false, dataPath: '/shadow/data' });
    expect(paths).toMatchObject({ baseDir: '/shadow', dataDir: '/shadow/data', dataRoot: 'shadow' });
    expect(paths.configPaths).toMatchObject({ dataDir: '/shadow/data', dataRoot: 'shadow', source: 'data-path' });
  });

  it('the container always reads its own tree as the household', () => {
    const paths = resolveRuntimeDataPaths({ isDocker: true, dataPath: '/data' });
    expect(paths).toMatchObject({ baseDir: '/usr/src/app', dataRoot: 'household' });
  });

  it('neither path set: nothing to start from', () => {
    expect(resolveRuntimeDataPaths({ isDocker: false })).toMatchObject({ baseDir: null, dataRoot: null });
  });
});
