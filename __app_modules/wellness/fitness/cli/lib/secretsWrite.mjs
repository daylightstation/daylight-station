/**
 * Save one user credential from a CLI and wait until the secrets store holds
 * it. A CLI that just spent a one-time OAuth code, or received a rotated
 * refresh token, must not report success while the write is still queued
 * (Infisical unreachable): that token would be lost when the process exits.
 *
 * Never puts the value in an error.
 *
 * @module cli/lib/fitness/secretsWrite
 */

import { CliError } from './context.mjs';

/**
 * @param {{setUserAuth: Function, flushSecrets: Function}} secrets - a ConfigService
 * @param {string} username
 * @param {string} service
 * @param {object} value
 * @returns {Promise<void>}
 * @throws {CliError} when a write did not land
 */
export async function saveUserAuthOrFail(secrets, username, service, value) {
  secrets.setUserAuth(service, value, username);
  const result = await secrets.flushSecrets();
  const pending = result?.pending ?? 0;
  if (pending > 0) {
    throw new CliError(
      `${service} credential for user "${username}" was not saved: ${pending} write(s) did not reach the secrets store `
      + '(is it reachable?). The store still holds the previous credential.',
    );
  }
}

export default saveUserAuthOrFail;
