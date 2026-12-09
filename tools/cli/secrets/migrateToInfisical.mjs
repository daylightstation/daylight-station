// tools/cli/secrets/migrateToInfisical.mjs

/**
 * Plan and apply the move of the YAML auth tree into Infisical, with the
 * de-duplication rules from the secrets design (2026-12-08):
 *
 *   household google GOOGLE_* keys  -> system google (api_key / books_api_key / cse_id)
 *   user buxfer                     -> dropped (household is the one in use)
 *   household foursquare, memos     -> dropped (user copies are the personal accounts)
 *   household payroll               -> merged into each user payroll (fields the user lacks), then dropped
 *   libby, login, sessions          -> never migrated (discontinued / app state)
 *
 * Rows carry folder, name and action only; values travel separately and are
 * never printed.
 */

import crypto from 'crypto';
import { encodeName, encodeValue, folderFor } from '#adapters/secrets/secretNames.mjs';

const NEVER = new Set(['libby', 'login', 'sessions']);
const GOOGLE_MOVES = { GOOGLE_API_KEY: 'api_key', GOOGLE_BOOKS_API_KEY: 'books_api_key', GOOGLE_CSE_ID: 'cse_id' };
const DROP_HOUSEHOLD = new Set(['foursquare', 'memos', 'payroll', 'google']);
const DROP_USER = new Set(['buxfer']);

const hash = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');

/**
 * @param {{secrets: object, system: object, households: object, users: object}} tree - plain values (loadAuthTree)
 * @param {Record<string, Record<string, string>>} existing - folder -> { name: raw value } now in Infisical
 * @returns {{rows: Array<{folder: string, name: string, action: string}>, values: Map<string, string>, errors: string[]}}
 */
export function planMigration(tree, existing = {}) {
  const wanted = new Map(); // `${folder} ${name}` -> { folder, name, raw, action? }
  const errors = [];
  const put = (folder, service, fields) => {
    for (const [field, value] of Object.entries(fields ?? {})) {
      const name = service === null ? field : encodeName(service, field);
      wanted.set(`${folder} ${name}`, { folder, name, raw: encodeValue(value) });
    }
  };

  put('/system', null, tree.secrets);
  const system = structuredClone(tree.system ?? {});
  for (const [service, fields] of Object.entries(system)) if (!NEVER.has(service)) put('/system', service, fields);

  const conflicts = [];
  for (const [householdId, services] of Object.entries(tree.households ?? {})) {
    const folder = folderFor('household', { householdId });
    for (const [service, fields] of Object.entries(services)) {
      if (NEVER.has(service)) continue;
      if (service === 'google') {
        for (const [from, to] of Object.entries(GOOGLE_MOVES)) {
          if (!(from in fields)) continue;
          const have = system.google?.[to];
          if (have === undefined) put('/system', 'google', { [to]: fields[from] });
          else if (have !== fields[from]) conflicts.push({ folder: '/system', name: encodeName('google', to) });
        }
        continue;
      }
      if (DROP_HOUSEHOLD.has(service)) continue;
      put(folder, service, fields);
    }
  }

  const householdPayroll = tree.households?.default?.payroll ?? null;
  for (const [username, services] of Object.entries(tree.users ?? {})) {
    let folder;
    try {
      folder = folderFor('user', { username });
    } catch (err) {
      errors.push(err.message);
      continue;
    }
    for (const [service, fields] of Object.entries(services)) {
      if (NEVER.has(service) || DROP_USER.has(service)) continue;
      const merged = service === 'payroll' && householdPayroll ? { ...householdPayroll, ...fields } : fields;
      put(folder, service, merged);
    }
  }

  const values = new Map();
  const rows = [];
  for (const [key, w] of wanted) {
    const have = existing[w.folder]?.[w.name];
    const action = have === undefined ? 'create' : (hash(have) === hash(w.raw) ? 'same' : 'update');
    rows.push({ folder: w.folder, name: w.name, action });
    values.set(key, w.raw);
  }
  for (const c of conflicts) {
    const key = `${c.folder} ${c.name}`;
    const row = rows.find((r) => `${r.folder} ${r.name}` === key);
    if (row) row.action = 'skip:conflict';
    else rows.push({ ...c, action: 'skip:conflict' });
  }
  rows.sort((a, b) => (a.folder + a.name).localeCompare(b.folder + b.name));
  return { rows, values, errors };
}

/** Write every create/update row. */
export async function applyMigration(client, rows, values) {
  let written = 0;
  for (const row of rows) {
    if (row.action !== 'create' && row.action !== 'update') continue;
    await client.upsertSecret({ path: row.folder, name: row.name, value: values.get(`${row.folder} ${row.name}`) });
    written += 1;
  }
  return written;
}
