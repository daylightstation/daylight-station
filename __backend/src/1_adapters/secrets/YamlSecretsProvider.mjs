// __backend/src/1_adapters/secrets/YamlSecretsProvider.mjs

import path from 'path';
import { ISecretsProvider } from '#system/secrets/ISecretsProvider.mjs';
import { fileExists, loadYamlFromPath, saveYamlToPath } from '#system/utils/FileIO.mjs';
import { loadAuthTree, authFilePath } from './authTree.mjs';

/**
 * Plain-text YAML secrets provider (layout: see authTree.mjs).
 *
 * Every value sits on disk unencrypted at a path the public repo documents,
 * so initialize() logs `secrets.plaintext` naming each file it loaded. The
 * encrypted and Infisical providers are the recommended choices.
 */
export class YamlSecretsProvider extends ISecretsProvider {
  #dataDir;
  #logger;
  #secrets = {};
  #systemAuth = {};
  #userAuth = {};
  #householdAuth = {};

  /**
   * @param {string} dataDir - Path to data directory
   * @param {object} [opts]
   * @param {object} [opts.logger]
   */
  constructor(dataDir, { logger = null } = {}) {
    super();
    if (!dataDir) {
      throw new Error('YamlSecretsProvider requires dataDir');
    }
    this.#dataDir = dataDir;
    this.#logger = logger;
  }

  async initialize() {
    const tree = loadAuthTree(this.#dataDir, { readFile: (rel) => this.#loadYaml(rel) });
    this.#secrets = tree.secrets;
    this.#systemAuth = tree.system;
    this.#householdAuth = tree.households;
    this.#userAuth = tree.users;
    if (tree.files.length > 0) {
      this.#logger?.warn?.('secrets.plaintext', { count: tree.files.length, files: tree.files });
    }
  }

  #loadYaml(relativePath) {
    const filePath = path.join(this.#dataDir, relativePath);
    if (!fileExists(filePath)) return null;
    try {
      return loadYamlFromPath(filePath) ?? null;
    } catch (err) {
      // js-yaml messages quote the offending line; keep only the position.
      const line = Number.isInteger(err?.mark?.line) ? ` at line ${err.mark.line + 1}` : '';
      console.error(`Failed to parse ${relativePath}${line}`);
      return null;
    }
  }

  #writeYaml(relativePath, data) {
    const filePath = path.join(this.#dataDir, relativePath);
    try {
      saveYamlToPath(filePath, data, { lineWidth: -1 });
    } catch (err) {
      console.error(`Failed to write ${relativePath}: ${err.message}`);
      throw err;  // Re-throw so callers know write failed
    }
  }

  // ─── Public: Reads ──────────────────────────────────

  getSecret(key) {
    return this.#secrets[key] ?? null;
  }

  getSystemAuth(platform, key) {
    return this.#systemAuth[platform]?.[key] ?? null;
  }

  getUserAuth(username, service) {
    return this.#userAuth[username]?.[service] ?? null;
  }

  getHouseholdAuth(householdId, service) {
    return this.#householdAuth[householdId]?.[service] ?? null;
  }

  // ─── Public: Writes ─────────────────────────────────

  setSecret(key, value) {
    this.#secrets[key] = value;
    this.#writeYaml(authFilePath('secrets'), this.#secrets);
  }

  setSystemAuth(platform, key, value) {
    this.#systemAuth[platform] ??= {};
    this.#systemAuth[platform][key] = value;
    this.#writeYaml(authFilePath('system', { service: platform }), this.#systemAuth[platform]);
  }

  setUserAuth(username, service, value) {
    this.#userAuth[username] ??= {};
    this.#userAuth[username][service] = value;
    this.#writeYaml(authFilePath('user', { username, service }), value);
  }

  setHouseholdAuth(householdId, service, value) {
    this.#householdAuth[householdId] ??= {};
    this.#householdAuth[householdId][service] = value;
    this.#writeYaml(authFilePath('household', { householdId, service }), value);
  }
}

export default YamlSecretsProvider;
