// __backend/src/1_adapters/secrets/authTree.mjs

/**
 * The on-disk secrets layout, shared by the file-backed providers.
 *
 *   system/secrets.yml                     flat KEY: value
 *   system/auth/{platform}.yml             system auth
 *   household[-{id}]/auth/{service}.yml    household auth
 *   users/{username}/auth/{service}.yml    user auth
 *
 * Skipped: names starting with '.' or '_' (backups, macOS metadata, test
 * users), 'example' dirs, '*.example.*' files and anything that is not YAML.
 */

import path from 'path';
import { listHouseholdDirs, parseHouseholdId, toFolderName } from '#system/utils/householdDirs.mjs';
import { fileExists, getStats, listEntries } from '#system/utils/FileIO.mjs';

const SECRETS_FILE = 'system/secrets.yml';

/**
 * Service names that are app state, not credentials (login hashes, session
 * lists): never encrypted, never migrated to Infisical.
 */
export const APP_STATE_SERVICES = Object.freeze(new Set(['login', 'sessions']));

function listDirs(dataDir, dir) {
  const full = path.join(dataDir, dir);
  if (!fileExists(full)) return [];
  return listEntries(full).filter((name) => {
    if (name.startsWith('.') || name.startsWith('_') || name === 'example') return false;
    try {
      return getStats(path.join(full, name))?.isDirectory() === true;
    } catch {
      return false;
    }
  });
}

function listYamlFiles(dataDir, dir) {
  const full = path.join(dataDir, dir);
  if (!fileExists(full)) return [];
  return listEntries(full)
    .filter((f) => /\.ya?ml$/.test(f) && !f.startsWith('.') && !f.startsWith('_') && !f.includes('.example.'))
    .map((f) => path.posix.join(dir, f));
}

/** The service a file holds: its name without `.yml`. */
export function serviceOf(relativePath) {
  return path.basename(relativePath).replace(/\.ya?ml$/, '');
}

/**
 * @param {string} dataDir
 * @param {object} opts
 * @param {(relativePath: string) => object|null} opts.readFile
 * @returns {{secrets: object, system: object, households: object, users: object, files: string[]}}
 */
export function loadAuthTree(dataDir, { readFile }) {
  const files = [];
  const load = (rel) => {
    const value = readFile(rel);
    if (value) files.push(rel);
    return value;
  };

  const secrets = fileExists(path.join(dataDir, SECRETS_FILE)) ? (load(SECRETS_FILE) ?? {}) : {};

  const system = {};
  for (const rel of listYamlFiles(dataDir, 'system/auth')) {
    const creds = load(rel);
    if (creds) system[serviceOf(rel)] = creds;
  }

  const households = {};
  for (const dir of listHouseholdDirs(dataDir)) {
    const id = parseHouseholdId(dir);
    for (const rel of listYamlFiles(dataDir, `${dir}/auth`)) {
      const creds = load(rel);
      if (creds) (households[id] ??= {})[serviceOf(rel)] = creds;
    }
  }

  const users = {};
  for (const username of listDirs(dataDir, 'users')) {
    for (const rel of listYamlFiles(dataDir, `users/${username}/auth`)) {
      const creds = load(rel);
      if (creds) (users[username] ??= {})[serviceOf(rel)] = creds;
    }
  }

  return { secrets, system, households, users, files };
}

/**
 * @param {'system'|'household'|'user'|'secrets'} scope
 * @param {{householdId?: string, username?: string, service?: string}} [ids]
 * @returns {string} path relative to dataDir
 */
export function authFilePath(scope, { householdId, username, service } = {}) {
  switch (scope) {
    case 'secrets': return SECRETS_FILE;
    case 'system': return `system/auth/${service}.yml`;
    case 'household': return `${toFolderName(householdId)}/auth/${service}.yml`;
    case 'user': return `users/${username}/auth/${service}.yml`;
    default: throw new Error(`Unknown secrets scope: ${scope}`);
  }
}
