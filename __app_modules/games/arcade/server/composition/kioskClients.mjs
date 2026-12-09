import { DaylightAndroidRestClient } from '#adapters/devices/DaylightAndroidRestClient.mjs';
import { DaylightAndroidArcadeKioskClient } from '../adapters/devices/DaylightAndroidArcadeKioskClient.mjs';

export const DAYLIGHT_ANDROID_PROVIDER = 'daylight-android';

/**
 * The control API client for one device on the Android kiosk app: its control
 * address from `content_control`, its token from the household auth file
 * (`{ <deviceId>: { token } }`, named by `auth_ref`). A token written into
 * devices.yml is ignored.
 *
 * @param {Object} [options.clientOptions] - extra DaylightAndroidRestClient config
 * @returns {DaylightAndroidRestClient|null} null when the device has no
 *   address to call or there is no http client
 */
export function createDaylightAndroidRestClient({ deviceId, control = {}, configService, httpClient, logger = console, clientOptions = {} }) {
  if (!control.host || !httpClient) return null;
  if (control.token) logger.warn?.('arcade.kiosk.inline_token_ignored', { deviceId });
  const token = control.auth_ref ? configService?.getHouseholdAuth?.(control.auth_ref)?.[deviceId]?.token : null;
  return new DaylightAndroidRestClient(
    { host: control.host, port: control.port, token: token || '', ...clientOptions },
    { httpClient, logger },
  );
}

/**
 * The kiosk client for one arcade device: the Android kiosk app's client, with
 * the per-device token from the household auth file (`{ <deviceId>: { token } }`).
 *
 * @returns {DaylightAndroidArcadeKioskClient|null} null when the device is not on the
 *   Android kiosk app or has no address to call
 */
export function createArcadeKioskClient({ deviceId, control = {}, configService, httpClient, logger = console }) {
  const restClient = control.provider === DAYLIGHT_ANDROID_PROVIDER
    ? createDaylightAndroidRestClient({ deviceId, control, configService, httpClient, logger })
    : null;
  if (!restClient) {
    logger.warn?.('arcade.kiosk.unconfigured', { deviceId, provider: control.provider ?? null });
    return null;
  }
  return new DaylightAndroidArcadeKioskClient({ restClient });
}
