import path from 'node:path';
import { fileExists } from '#system/utils/FileIO.mjs';

export function backendModulePaths(moduleUrl) {
  const backendRoot = path.join(path.dirname(new URL(moduleUrl).pathname), '..', '..');
  return { backendRoot, envFile: path.join(backendRoot, '..', '.env'), repoRoot: path.join(backendRoot, '..') };
}

/**
 * Where the server reads its data. `DAYLIGHT_BASE_PATH` (or the container's
 * own tree) is the household's data: `dataRoot: 'household'`. Only outside a
 * container, with no base path, does `DAYLIGHT_DATA_PATH` name the data
 * directory itself: a shadow tree, `dataRoot: 'shadow'`, which is what the
 * live tests require before they write anything.
 */
export function resolveRuntimeDataPaths({ isDocker = fileExists('/.dockerenv'), basePath, dataPath } = {}) {
  let baseDir = null;
  let dataDir = null;
  let dataRoot = 'household';
  if (isDocker) {
    baseDir = '/usr/src/app';
  } else if (basePath) {
    baseDir = basePath;
  } else if (dataPath) {
    dataDir = path.resolve(dataPath);
    baseDir = path.dirname(dataDir);
    dataRoot = 'shadow';
  }
  if (!baseDir) return { isDocker, baseDir: null, dataRoot: null };
  dataDir = dataDir ?? path.join(baseDir, 'data');
  const configDir = path.join(dataDir, 'system', 'config');
  let source = 'env';
  if (isDocker) source = 'docker';
  else if (dataRoot === 'shadow') source = 'data-path';
  return {
    isDocker,
    baseDir,
    dataDir,
    dataRoot,
    configDir,
    configPaths: { configDir, dataDir, dataRoot, source },
    configExists: fileExists(path.join(configDir, 'system.yml')) || fileExists(path.join(configDir, 'app.yml')),
  };
}

export const runtimeLogDirectory = (mediaDir) => path.join(mediaDir, 'logs');
