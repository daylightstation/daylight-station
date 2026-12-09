// The device fleet (host + token per device) from the secrets provider: household
// credential `daylight-android`, read from the data dir the CLI resolves.
import { openSecrets } from '#composition/secrets/openSecrets.mjs';

export async function fleetFromProvider({ env = process.env, open = openSecrets } = {}) {
  const dataDir = env.DAYLIGHT_DATA_PATH || (env.DAYLIGHT_BASE_PATH ? `${env.DAYLIGHT_BASE_PATH}/data` : null);
  if (!dataDir) {
    throw new Error('no tokens: set DAYLIGHT_ANDROID_TOKENS (a file), or DAYLIGHT_BASE_PATH so the household daylight-android credential can be read');
  }
  let fleet;
  try {
    fleet = (await open({ dataDir, env })).getHouseholdAuth('daylight-android');
  } catch (e) {
    throw new Error(`secrets provider unavailable (${e?.code || e?.name || 'error'})`);
  }
  if (!fleet || typeof fleet !== 'object') throw new Error('the household daylight-android credential is not set');
  return fleet;
}
