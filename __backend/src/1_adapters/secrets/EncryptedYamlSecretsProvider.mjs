// __backend/src/1_adapters/secrets/EncryptedYamlSecretsProvider.mjs

import path from 'path';
import { ISecretsProvider } from '#system/secrets/ISecretsProvider.mjs';
import { fileExists, loadYamlFromPath, saveYamlToPathAtomic } from '#system/utils/FileIO.mjs';
import { loadAuthTree, authFilePath } from './authTree.mjs';
import { decryptValue, encryptValue, isEncrypted, keyId } from './encryptedValues.mjs';
import { resolveKey } from './keySources.mjs';

/**
 * The same files and paths as the YAML provider (authTree.mjs), with every
 * value encrypted (encryptedValues.mjs). Each file carries
 * `_encryption: { version: 1, key_id }` so a wrong key fails the boot naming
 * the file, instead of yielding garbage or a silent "missing".
 *
 * The key comes from `keyConfig` (keySources.mjs) and is resolved in
 * initialize(); it is held in memory only.
 */

export class EncryptedSecretsError extends Error {
  constructor(message, { code, file, field = null }) {
    super(message);
    this.name = 'EncryptedSecretsError';
    this.code = code;
    this.file = file;
    this.field = field;
  }
}

const META = '_encryption';

export class EncryptedYamlSecretsProvider extends ISecretsProvider {
  #dataDir;
  #keyConfig;
  #logger;
  #env;
  #execFile;
  #key = null;
  #secrets = {};
  #system = {};
  #households = {};
  #users = {};

  /**
   * @param {string} dataDir
   * @param {object} opts
   * @param {object} opts.keyConfig - see keySources.mjs
   * @param {object} [opts.logger]
   * @param {object} [opts.env=process.env]
   * @param {Function} [opts.execFile] - for the command key source (tests)
   */
  constructor(dataDir, { keyConfig, logger = null, env = process.env, execFile } = {}) {
    super();
    if (!dataDir) throw new Error('EncryptedYamlSecretsProvider requires dataDir');
    if (!keyConfig) throw new Error('EncryptedYamlSecretsProvider requires secrets.encrypted.key');
    this.#dataDir = dataDir;
    this.#keyConfig = keyConfig;
    this.#logger = logger;
    this.#env = env;
    this.#execFile = execFile;
  }

  async initialize() {
    this.#key = await resolveKey(this.#keyConfig, { dataDir: this.#dataDir, env: this.#env, execFile: this.#execFile });
    const tree = loadAuthTree(this.#dataDir, { readFile: (rel) => this.#readFile(rel) });
    this.#secrets = tree.secrets;
    this.#system = tree.system;
    this.#households = tree.households;
    this.#users = tree.users;
    this.#logger?.info?.('secrets.encrypted.loaded', { files: tree.files.length, keyId: keyId(this.#key) });
  }

  #readFile(rel) {
    const full = path.join(this.#dataDir, rel);
    if (!fileExists(full)) return null;
    let doc;
    try {
      doc = loadYamlFromPath(full);
    } catch {
      throw new EncryptedSecretsError(`${rel} is not valid YAML`, { code: 'malformed', file: rel });
    }
    if (!doc || typeof doc !== 'object') return null;
    const meta = doc[META];
    if (meta && meta.key_id !== keyId(this.#key)) {
      throw new EncryptedSecretsError(`${rel} was encrypted with a different key`, { code: 'key_mismatch', file: rel });
    }
    const out = {};
    for (const [field, value] of Object.entries(doc)) {
      if (field === META) continue;
      if (isEncrypted(value)) {
        try {
          out[field] = decryptValue(value, this.#key, `${rel}#${field}`);
        } catch (err) {
          throw new EncryptedSecretsError(`${rel} field "${field}" could not be decrypted (${err.code})`, { code: err.code, file: rel, field });
        }
      } else {
        out[field] = value;
        this.#logger?.warn?.('secrets.plaintext_value', { file: rel, field });
      }
    }
    return out;
  }

  #writeFile(rel, fields) {
    if (!this.#key) throw new Error('EncryptedYamlSecretsProvider not initialized');
    const doc = { [META]: { version: 1, key_id: keyId(this.#key) } };
    for (const [field, value] of Object.entries(fields ?? {})) {
      doc[field] = encryptValue(value, this.#key, `${rel}#${field}`);
    }
    saveYamlToPathAtomic(path.join(this.#dataDir, rel), doc, { lineWidth: -1 });
  }

  // ─── Reads ──────────────────────────────────────────

  getSecret(key) { return this.#secrets[key] ?? null; }
  getSystemAuth(platform, key) { return this.#system[platform]?.[key] ?? null; }
  getUserAuth(username, service) { return this.#users[username]?.[service] ?? null; }
  getHouseholdAuth(householdId, service) { return this.#households[householdId]?.[service] ?? null; }

  // ─── Writes (file first, then memory: a failed write leaves memory as on disk) ──

  setSecret(key, value) {
    const next = { ...this.#secrets, [key]: value };
    this.#writeFile(authFilePath('secrets'), next);
    this.#secrets = next;
  }

  setSystemAuth(platform, key, value) {
    const next = { ...(this.#system[platform] ?? {}), [key]: value };
    this.#writeFile(authFilePath('system', { service: platform }), next);
    this.#system[platform] = next;
  }

  setUserAuth(username, service, value) {
    this.#writeFile(authFilePath('user', { username, service }), value);
    (this.#users[username] ??= {})[service] = value;
  }

  setHouseholdAuth(householdId, service, value) {
    this.#writeFile(authFilePath('household', { householdId, service }), value);
    (this.#households[householdId] ??= {})[service] = value;
  }
}

export default EncryptedYamlSecretsProvider;
