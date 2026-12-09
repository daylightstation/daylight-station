// tools/cli/secrets/fileCommands.mjs

import crypto from 'crypto';
import path from 'path';
import { fileExists, getStats, listEntries, loadYamlFromPath, saveYamlToPathAtomic } from '#system/utils/FileIO.mjs';
import { loadAuthTree } from '#adapters/secrets/authTree.mjs';
import { encryptDocument, isEncrypted, ENCRYPTION_META } from '#adapters/secrets/encryptedValues.mjs';

/** A fresh 32-byte key, base64. */
export function keygen() {
  return crypto.randomBytes(32).toString('base64');
}

function isDir(p) {
  try { return getStats(p)?.isDirectory() === true; } catch { return false; }
}

/** Every `_backups` folder under an auth dir (relative paths). */
function backupDirs(dataDir) {
  const authDirs = ['system/auth'];
  for (const top of listEntries(dataDir)) {
    if (top === 'household' || top.startsWith('household-')) authDirs.push(`${top}/auth`);
  }
  if (fileExists(path.join(dataDir, 'users'))) {
    for (const u of listEntries(path.join(dataDir, 'users'))) authDirs.push(`users/${u}/auth`);
  }
  return authDirs
    .map((d) => `${d}/_backups`)
    .filter((d) => isDir(path.join(dataDir, d)));
}

/**
 * Encrypt every auth file that still holds a plain value. Dry run by default.
 * `_backups` folders are listed, never touched: deleting them is the
 * operator's call, file by file.
 *
 * @param {{dataDir: string, key: Buffer, apply?: boolean}} opts
 * @returns {{files: string[], backups: string[]}}
 */
export function encryptTree({ dataDir, key, apply = false }) {
  const docs = new Map();
  loadAuthTree(dataDir, {
    readFile: (rel) => {
      const doc = loadYamlFromPath(path.join(dataDir, rel));
      if (doc && typeof doc === 'object') docs.set(rel, doc);
      return doc;
    },
  });
  const files = [];
  for (const [rel, doc] of docs) {
    const plain = Object.entries(doc).filter(([f, v]) => f !== ENCRYPTION_META && !isEncrypted(v));
    if (plain.length === 0) continue;
    if (Object.entries(doc).some(([f, v]) => f !== ENCRYPTION_META && isEncrypted(v))) {
      throw new Error(`${rel} mixes encrypted and plain values; fix it by hand (secrets.cli.mjs status)`);
    }
    files.push(rel);
    if (apply) saveYamlToPathAtomic(path.join(dataDir, rel), encryptDocument(rel, doc, key), { lineWidth: -1 });
  }
  return { files, backups: backupDirs(dataDir) };
}
