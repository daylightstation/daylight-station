/**
 * YamlIngestLedger: IIngestLedger as one household YAML file,
 * `{users: {<user>: {batches: {...}, events: {...}}}}`.
 *
 * The file is rewritten on every change, so it is read with `loadYaml` (absent
 * is empty; unreadable or corrupt throws, never "empty") and written with
 * `saveYamlToPathAtomic` (readers see the old or the new file, never half).
 * The path comes from the household data service, injected.
 *
 * @module location/adapters/YamlIngestLedger
 */
import { loadYaml, saveYamlToPathAtomic } from '#system/utils/FileIO.mjs';
import { IIngestLedger } from '../application/ports/IIngestLedger.mjs';

export class YamlIngestLedger extends IIngestLedger {
  #basePath;

  /** @param {{basePath: () => string}} deps - the file's path without extension */
  constructor({ basePath }) {
    super();
    if (typeof basePath !== 'function') throw new TypeError('YamlIngestLedger requires basePath');
    this.#basePath = basePath;
  }

  #readAll() {
    const document = loadYaml(this.#basePath());
    if (document == null) return { users: {} };
    if (typeof document !== 'object' || Array.isArray(document)) throw new Error('Location ingest ledger is not a mapping');
    return { ...document, users: document.users && typeof document.users === 'object' ? document.users : {} };
  }

  load(user) {
    const entry = this.#readAll().users[user];
    return { batches: { ...(entry?.batches ?? {}) }, events: { ...(entry?.events ?? {}) } };
  }

  save(user, ledger) {
    const document = this.#readAll();
    document.users = { ...document.users, [user]: { batches: ledger.batches, events: ledger.events } };
    saveYamlToPathAtomic(`${this.#basePath()}.yml`, document);
  }
}

export default YamlIngestLedger;
