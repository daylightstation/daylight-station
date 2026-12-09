// tools/cli/secrets/fileCommands.mjs

import crypto from 'crypto';
import path from 'path';
import { fileExists, getStats, listEntries, loadYamlFromPath, saveYamlToPathAtomic } from '#system/utils/FileIO.mjs';
import { loadAuthTree, serviceOf, APP_STATE_SERVICES } from '#adapters/secrets/authTree.mjs';
import { decryptValue, encryptDocument, isEncrypted, keyId, ENCRYPTION_META } from '#adapters/secrets/encryptedValues.mjs';

const SAVE = { lineWidth: -1, preserveMode: true, newFileMode: 0o600 };

/** Every auth file's parsed document, app-state files left out. */
function authDocs(dataDir) {
  const docs = new Map();
  loadAuthTree(dataDir, {
    readFile: (rel) => {
      const doc = loadYamlFromPath(path.join(dataDir, rel));
      if (doc && typeof doc === 'object' && !APP_STATE_SERVICES.has(serviceOf(rel))) docs.set(rel, doc);
      return doc;
    },
  });
  return docs;
}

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
 * operator's call, file by file. App state (login, sessions) is skipped.
 *
 * @param {{dataDir: string, key: Buffer, apply?: boolean}} opts
 * @returns {{files: string[], backups: string[]}}
 */
export function encryptTree({ dataDir, key, apply = false }) {
  const docs = authDocs(dataDir);
  const files = [];
  for (const [rel, doc] of docs) {
    const plain = Object.entries(doc).filter(([f, v]) => f !== ENCRYPTION_META && !isEncrypted(v));
    if (plain.length === 0) continue;
    if (Object.entries(doc).some(([f, v]) => f !== ENCRYPTION_META && isEncrypted(v))) {
      throw new Error(`${rel} mixes encrypted and plain values; fix it by hand (secrets.cli.mjs status)`);
    }
    files.push(rel);
    if (apply) saveYamlToPathAtomic(path.join(dataDir, rel), encryptDocument(rel, doc, key), SAVE);
  }
  return { files, backups: backupDirs(dataDir) };
}

/**
 * Undo `encryptTree`: every encrypted auth file back to plain values. Dry run
 * by default. Refuses (and writes nothing) unless `key` is the key every
 * encrypted file names in `_encryption.key_id`.
 *
 * @param {{dataDir: string, key: Buffer, apply?: boolean}} opts
 * @returns {{files: string[]}}
 */
export function decryptTree({ dataDir, key, apply = false }) {
  const id = keyId(key);
  const plan = [];
  for (const [rel, doc] of authDocs(dataDir)) {
    const fields = Object.entries(doc).filter(([f]) => f !== ENCRYPTION_META);
    if (!doc[ENCRYPTION_META] && !fields.some(([, v]) => isEncrypted(v))) continue;
    if (doc[ENCRYPTION_META]?.key_id !== id) {
      throw new Error(`${rel} was not encrypted with this key (key id ${id}); nothing written`);
    }
    const plain = {};
    for (const [field, value] of fields) {
      try {
        plain[field] = isEncrypted(value) ? decryptValue(value, key, `${rel}#${field}`) : value;
      } catch (err) {
        throw new Error(`${rel} field "${field}" could not be decrypted (${err.code}); nothing written`);
      }
    }
    plan.push([rel, plain]);
  }
  if (apply) for (const [rel, plain] of plan) saveYamlToPathAtomic(path.join(dataDir, rel), plain, SAVE);
  return { files: plan.map(([rel]) => rel) };
}
