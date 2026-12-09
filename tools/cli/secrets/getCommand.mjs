// tools/cli/secrets/getCommand.mjs

/**
 * `secrets.cli.mjs get <system|household|user> <service> <field>`: one value,
 * or why there is none. "not found" only when the store answered; an
 * unreachable Infisical says "unavailable" instead.
 *
 * @param {object} secrets - ConfigService (openSecrets)
 * @param {[string, string, string]} positional - scope, service, field
 * @param {{user?: string|null, household?: string|null}} ids
 * @returns {{value: any} | {error: string}}
 */
export function lookupSecret(secrets, [scope, service, field], { user = null, household = null } = {}) {
  const value = scope === 'system' ? secrets.getSystemAuth(service, field)
    : scope === 'household' ? secrets.getHouseholdAuth(service, household || null)?.[field]
      : scope === 'user' ? secrets.getUserAuth(service, user || null)?.[field]
        : undefined;
  if (value !== undefined && value !== null) return { value };
  const status = secrets.getSecretsStatus?.() ?? null;
  if (status && status.state !== 'ready') {
    return { error: `unavailable: the secrets store could not be read (${status.lastCause ?? status.state}): ${scope} ${service} ${field}` };
  }
  return { error: `not found: ${scope} ${service} ${field}` };
}

export default lookupSecret;
