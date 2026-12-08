/**
 * YamlApprovalConfig: IApprovalConfig over the household's
 * `state-gates/approvals.yml` (read through the injected reader, fresh each
 * time). A file that fails validation is refused whole, logged once as
 * `approvals.config-invalid` (code APPROVALS_CONFIG_INVALID) with every YAML
 * path, and the last valid config stays in effect. No file: no request types.
 *
 * @module approvals/adapters/YamlApprovalConfig
 */
import { IApprovalConfig } from '../application/ports/IApprovalConfig.mjs';
import { parseApprovalConfig } from '../domain/RequestType.mjs';

const EMPTY = Object.freeze({ types: new Map(), groups: Object.freeze({}) });

export class YamlApprovalConfig extends IApprovalConfig {
  #readConfig; #users; #devices; #logger;
  #lastText = undefined;
  #valid = EMPTY;

  /**
   * @param {Object} deps
   * @param {() => Object|null} deps.readConfig
   * @param {() => string[]} deps.users - the household's user ids
   * @param {() => string[]} deps.devices - the household's device ids
   * @param {Object} [deps.logger]
   */
  constructor({ readConfig, users, devices, logger = null }) {
    super();
    if (typeof readConfig !== 'function' || typeof users !== 'function' || typeof devices !== 'function') {
      throw new TypeError('YamlApprovalConfig requires readConfig, users and devices');
    }
    this.#readConfig = readConfig; this.#users = users; this.#devices = devices; this.#logger = logger;
  }

  current() {
    let document;
    try {
      document = this.#readConfig() ?? null;
    } catch (error) {
      this.#logger?.error?.('approvals.config-unreadable', { error: error.message });
      return this.#valid;
    }
    const text = JSON.stringify(document);
    if (text === this.#lastText) return this.#valid;
    this.#lastText = text;
    if (document == null) {
      this.#valid = EMPTY;
      return this.#valid;
    }
    const parsed = parseApprovalConfig(document, { users: this.#users(), devices: this.#devices() });
    if (!parsed.ok) {
      this.#logger?.error?.('approvals.config-invalid', { code: 'APPROVALS_CONFIG_INVALID', errors: parsed.errors });
      return this.#valid;
    }
    this.#valid = parsed.config;
    this.#logger?.info?.('approvals.config-loaded', { types: [...parsed.config.types.keys()] });
    return this.#valid;
  }
}

export default YamlApprovalConfig;
