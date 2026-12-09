import { ConfigurationError } from '#system/utils/errors/index.mjs';
import { YamlSecretsProvider } from './YamlSecretsProvider.mjs';
import { EncryptedYamlSecretsProvider } from './EncryptedYamlSecretsProvider.mjs';
import { VaultSecretsProvider } from './VaultSecretsProvider.mjs';
import { InfisicalClient, isAllowedInfisicalDomain } from './InfisicalClient.mjs';
import { InfisicalOverlaySecretsProvider } from './InfisicalOverlaySecretsProvider.mjs';
import { InfisicalSecretsProvider } from './InfisicalSecretsProvider.mjs';
import { readSecretFile } from './secretFiles.mjs';

function createFileProvider(dataDir, systemConfig, options = {}) {
  const providerType = systemConfig.secrets?.provider ?? 'yaml';
  switch (providerType) {
    case 'yaml': return new YamlSecretsProvider(dataDir, { logger: options.logger });
    case 'encrypted': {
      const keyConfig = systemConfig.secrets?.encrypted?.key;
      if (!keyConfig) {
        throw new ConfigurationError('secrets.provider is encrypted but secrets.encrypted.key is not set', {
          code: 'ENCRYPTED_KEY_NOT_CONFIGURED', key: 'secrets.encrypted.key',
        });
      }
      return new EncryptedYamlSecretsProvider(dataDir, { keyConfig, logger: options.logger, env: options.env ?? process.env });
    }
    case 'vault': return new VaultSecretsProvider(systemConfig.secrets?.vault);
    default:
      throw new ConfigurationError(`Unknown secrets provider: ${providerType}`, {
        code: 'UNKNOWN_SECRETS_PROVIDER', key: 'secrets.provider', value: providerType,
      });
  }
}

/**
 * Infisical connection settings. Credentials come only from the environment;
 * the project id and environment may also sit in system config
 * (`secrets.infisical.projectId` / `.environment`), the env var wins.
 *
 * The client secret may come from INFISICAL_CLIENT_SECRET_FILE (preferred: a
 * read-only mounted file stays out of `docker inspect` and environ dumps) or
 * INFISICAL_CLIENT_SECRET. The file must not be inside the data folder.
 *
 * @param {object} env
 * @param {object} [infisicalConfig]
 * @param {{dataDir?: string}} [opts]
 * @returns {{configured: boolean, missing: string[], invalid: string[], settings?: object}}
 */
export function resolveInfisicalSettings(env = {}, infisicalConfig = {}, { dataDir } = {}) {
  const invalid = [];
  let clientSecret = env.INFISICAL_CLIENT_SECRET || null;
  if (env.INFISICAL_CLIENT_SECRET_FILE) {
    try {
      clientSecret = readSecretFile(env.INFISICAL_CLIENT_SECRET_FILE, { dataDir, label: 'INFISICAL_CLIENT_SECRET_FILE' });
    } catch {
      clientSecret = null;
      invalid.push('INFISICAL_CLIENT_SECRET_FILE');
    }
  }
  const settings = {
    domain: env.INFISICAL_DOMAIN || null,
    clientId: env.INFISICAL_CLIENT_ID || null,
    clientSecret,
    projectId: env.INFISICAL_PROJECT_ID || infisicalConfig?.projectId || null,
    environment: env.INFISICAL_ENVIRONMENT || infisicalConfig?.environment || 'prod',
  };
  const missing = [
    ['INFISICAL_DOMAIN', settings.domain],
    ['INFISICAL_CLIENT_ID', settings.clientId],
    ['INFISICAL_CLIENT_SECRET', settings.clientSecret || invalid.length ? 'x' : null],
    ['INFISICAL_PROJECT_ID', settings.projectId],
  ].filter(([, v]) => !v).map(([k]) => k);
  if (settings.domain && !isAllowedInfisicalDomain(settings.domain)) invalid.push('INFISICAL_DOMAIN');
  if (missing.length || invalid.length) return { configured: false, missing, invalid };
  return { configured: true, missing, invalid, settings };
}

/**
 * Select the configured external secrets persistence implementation.
 *
 * With `options.env` (the server passes process.env), household auth names
 * listed in `secrets.infisical.householdAuth` are read from Infisical at boot
 * and the file provider stays the fallback. Without it (CLI, tests) the file
 * provider is returned as before.
 *
 * @param {string} dataDir
 * @param {object} systemConfig
 * @param {object} [options]
 * @param {object} [options.env]
 * @param {object} [options.logger]
 * @param {Function} [options.fetch]
 * @param {number} [options.bootTimeoutMs]
 * @param {number} [options.retryDelayMs]
 * @param {Function} [options.setTimer]
 */
export function createSecretsProvider(dataDir, systemConfig, options = {}) {
  if ((systemConfig.secrets?.provider ?? 'yaml') === 'infisical') {
    return createInfisicalProvider(dataDir, systemConfig, options);
  }
  const base = createFileProvider(dataDir, systemConfig, options);
  const { env, logger } = options;
  if (!env) return base;

  const infisicalConfig = systemConfig.secrets?.infisical ?? {};
  const resolved = resolveInfisicalSettings(env, infisicalConfig, { dataDir });
  if (resolved.invalid?.length) {
    // Never send credentials over plain HTTP (loopback excepted).
    logger?.error?.('secrets.infisical.config_invalid', {
      invalid: resolved.invalid, reason: invalidReason(resolved.invalid), source: 'yaml',
    });
    return base;
  }
  if (!resolved.configured) {
    logger?.info?.('secrets.infisical.not_configured', { missing: resolved.missing, source: 'yaml' });
    return base;
  }

  const mappings = infisicalConfig.householdAuth ?? {};
  if (Object.keys(mappings).length === 0) {
    logger?.warn?.('secrets.infisical.no_mappings', {
      hint: 'add secrets.infisical.householdAuth to system config', source: 'yaml',
    });
    return base;
  }

  const client = options.client ?? new InfisicalClient({ ...resolved.settings, fetch: options.fetch });
  logger?.info?.('secrets.infisical.configured', {
    domain: resolved.settings.domain,
    environment: resolved.settings.environment,
    names: Object.keys(mappings),
  });
  return new InfisicalOverlaySecretsProvider({
    inner: base,
    client,
    mappings,
    householdId: systemConfig.defaultHouseholdId ?? 'default',
    logger,
    bootTimeoutMs: options.bootTimeoutMs,
    retryDelayMs: options.retryDelayMs,
    setTimer: options.setTimer,
    refreshIntervalMs: options.refreshIntervalMs,
    now: options.now,
  });
}

function invalidReason(invalid) {
  return invalid.includes('INFISICAL_DOMAIN')
    ? 'INFISICAL_DOMAIN must be https (http only for localhost)'
    : 'INFISICAL_CLIENT_SECRET_FILE must be a readable, non-empty file outside the data folder';
}

/**
 * `secrets.provider: infisical` — every scope from one Infisical project.
 * The owner asked for Infisical, so incomplete settings fail the boot loudly
 * instead of quietly serving YAML. `secrets.infisical.fallback: yaml` keeps
 * the YAML tree as a per-name fallback during migration only.
 */
function createInfisicalProvider(dataDir, systemConfig, options) {
  const env = options.env ?? process.env;
  const infisicalConfig = systemConfig.secrets?.infisical ?? {};
  const resolved = resolveInfisicalSettings(env, infisicalConfig, { dataDir });
  if (!resolved.configured) {
    const names = [...resolved.missing, ...resolved.invalid];
    throw new ConfigurationError(`secrets.provider is infisical but these settings are missing or invalid: ${names.join(', ')}`, {
      code: 'INFISICAL_NOT_CONFIGURED', key: 'secrets.provider', value: 'infisical',
    });
  }
  const overlayNames = Object.keys(infisicalConfig.householdAuth ?? {});
  if (overlayNames.length > 0) {
    // The overlay mapping only works with a file provider; with provider:
    // infisical it would be ignored and those names would read as missing.
    throw new ConfigurationError(
      `secrets.provider is infisical but secrets.infisical.householdAuth still maps: ${overlayNames.join(', ')}. `
      + 'migrate them, then remove householdAuth (secrets.cli.mjs migrate-infisical --from-overlay)', {
        code: 'INFISICAL_OVERLAY_CONFLICT', key: 'secrets.infisical.householdAuth', value: overlayNames,
      });
  }
  const fallbackType = infisicalConfig.fallback ?? null;
  if (fallbackType && fallbackType !== 'yaml') {
    throw new ConfigurationError(`Unknown secrets.infisical.fallback: ${fallbackType}`, {
      code: 'UNKNOWN_SECRETS_FALLBACK', key: 'secrets.infisical.fallback', value: fallbackType,
    });
  }
  const fallback = fallbackType === 'yaml' ? new YamlSecretsProvider(dataDir, { logger: options.logger }) : null;
  const client = options.client ?? new InfisicalClient({ ...resolved.settings, fetch: options.fetch });
  options.logger?.info?.('secrets.infisical.configured', {
    domain: resolved.settings.domain,
    environment: resolved.settings.environment,
    provider: 'infisical',
    fallback: fallbackType,
  });
  return new InfisicalSecretsProvider({
    client,
    logger: options.logger,
    fallback,
    defaultHouseholdId: systemConfig.defaultHouseholdId ?? 'default',
    bootTimeoutMs: options.bootTimeoutMs ?? infisicalConfig.bootTimeoutMs,
    retryDelayMs: options.retryDelayMs,
    setTimer: options.setTimer,
    now: options.now,
  });
}

export default createSecretsProvider;
