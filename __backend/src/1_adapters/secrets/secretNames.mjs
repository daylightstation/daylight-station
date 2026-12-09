// __backend/src/1_adapters/secrets/secretNames.mjs

/**
 * How a credential file maps onto Infisical (one folder level per scope):
 *
 *   /system             system auth + flat system/secrets.yml keys
 *   /household          household auth (default household)
 *   /household_{id}     another household
 *   /user_{username}    one person's auth
 *
 * One file = one service; one top-level field = one secret named
 * `{service}__{field}`, case preserved (fields like `approvalsToken` and
 * services like `fullykiosk-piano` must round-trip exactly). A name with no
 * `__` is a flat secrets.yml key. Values that are not strings are stored as
 * `json:` + JSON so their type round-trips.
 */

export class SecretNameError extends Error {
  constructor(message) {
    super(message);
    this.name = 'SecretNameError';
  }
}

const SEP = '__';
const JSON_PREFIX = 'json:';
const USERNAME = /^[a-z0-9_-]+$/i;

export function encodeName(service, field) {
  if (!service || typeof service !== 'string') throw new SecretNameError('service name is empty');
  if (service.includes(SEP)) throw new SecretNameError(`service name "${service}" contains "${SEP}"`);
  if (field === '' || field === null || field === undefined) throw new SecretNameError(`empty field in service "${service}"`);
  return `${service}${SEP}${field}`;
}

/** @returns {{service: string, field: string} | {flatKey: string}} */
export function decodeName(name) {
  const at = name.indexOf(SEP);
  if (at <= 0) return { flatKey: name };
  return { service: name.slice(0, at), field: name.slice(at + SEP.length) };
}

export function encodeValue(value) {
  if (typeof value === 'string' && !value.startsWith(JSON_PREFIX)) return value;
  return JSON_PREFIX + JSON.stringify(value);
}

export function decodeValue(raw) {
  if (typeof raw !== 'string' || !raw.startsWith(JSON_PREFIX)) return raw;
  return JSON.parse(raw.slice(JSON_PREFIX.length));
}

/**
 * @param {'system'|'secrets'|'household'|'user'} scope
 * @param {{householdId?: string, username?: string}} [ids]
 */
export function folderFor(scope, { householdId = 'default', username } = {}) {
  switch (scope) {
    case 'system':
    case 'secrets':
      return '/system';
    case 'household':
      if (householdId === 'default') return '/household';
      if (!USERNAME.test(householdId)) throw new SecretNameError(`household id "${householdId}" cannot be a folder name`);
      return `/household_${householdId}`;
    case 'user':
      if (!username || !USERNAME.test(username)) throw new SecretNameError(`username "${username}" cannot be a folder name`);
      return `/user_${username}`;
    default:
      throw new SecretNameError(`unknown scope "${scope}"`);
  }
}

/** @returns {{scope: 'system'} | {scope: 'household', householdId: string} | {scope: 'user', username: string} | null} */
export function parseFolder(name) {
  if (name === 'system') return { scope: 'system' };
  if (name === 'household') return { scope: 'household', householdId: 'default' };
  if (name.startsWith('household_') && name.length > 10) return { scope: 'household', householdId: name.slice(10) };
  if (name.startsWith('user_') && name.length > 5) return { scope: 'user', username: name.slice(5) };
  return null;
}
