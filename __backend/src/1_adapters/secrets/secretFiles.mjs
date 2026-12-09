// __backend/src/1_adapters/secrets/secretFiles.mjs

import path from 'path';
import { resolveRealPath, readTextFromPath } from '#system/utils/FileIO.mjs';

/**
 * A credential that unlocks the secrets (the Infisical client secret, the
 * encryption key) must never sit inside the data folder: that folder's
 * layout is public, so a key there is a key beside the lock.
 */
export class SecretFileError extends Error {
  constructor(message, code) {
    super(message);
    this.name = 'SecretFileError';
    this.code = code;
  }
}

function within(child, parent) {
  const rel = path.relative(parent, child);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

/** True when `file` (through symlinks, where they resolve) lies inside `dataDir`. */
export function isInsideDataDir(file, dataDir) {
  if (!dataDir) return false;
  const fileAbs = path.resolve(file);
  const dataAbs = path.resolve(dataDir);
  if (within(fileAbs, dataAbs)) return true;
  const fileReal = resolveRealPath(fileAbs);
  const dataReal = resolveRealPath(dataAbs) ?? dataAbs;
  return fileReal ? within(fileReal, dataReal) : false;
}

/**
 * Read a one-value credential file, trimmed. Errors name the file's role,
 * never its content.
 * @param {string} file
 * @param {{dataDir?: string, label: string}} opts
 * @returns {string}
 */
export function readSecretFile(file, { dataDir, label }) {
  if (isInsideDataDir(file, dataDir)) {
    throw new SecretFileError(`${label} must not be inside the data folder`, 'inside_data_dir');
  }
  let text;
  try {
    text = readTextFromPath(file);
  } catch {
    throw new SecretFileError(`${label} could not be read`, 'unreadable');
  }
  const value = String(text ?? '').trim();
  if (!value) throw new SecretFileError(`${label} is empty`, 'empty');
  return value;
}
