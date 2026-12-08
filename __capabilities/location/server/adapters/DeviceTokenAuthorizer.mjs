/**
 * DeviceTokenAuthorizer: IDeviceAuthorizer over the household's device file
 * and the device token check the phone inbox already uses. Both are injected:
 *   - `deviceConfig(key)`: the device's entry; its binding is `location: {users: [...]}`.
 *   - `checkToken(key, token)`: true, or a reason string (never the token).
 *
 * @module location/adapters/DeviceTokenAuthorizer
 */
import { IDeviceAuthorizer } from '../application/ports/IDeviceAuthorizer.mjs';

export class DeviceTokenAuthorizer extends IDeviceAuthorizer {
  #deviceConfig; #checkToken;

  /**
   * @param {Object} deps
   * @param {(deviceKey: string) => Object|null|undefined} deps.deviceConfig
   * @param {(deviceKey: string, token: string) => true|string} deps.checkToken
   */
  constructor({ deviceConfig, checkToken }) {
    super();
    if (typeof deviceConfig !== 'function' || typeof checkToken !== 'function') {
      throw new TypeError('DeviceTokenAuthorizer requires deviceConfig and checkToken');
    }
    this.#deviceConfig = deviceConfig; this.#checkToken = checkToken;
  }

  boundUsers(deviceKey) {
    const users = this.#deviceConfig(deviceKey)?.location?.users;
    if (!Array.isArray(users)) return null;
    const list = users.filter((user) => typeof user === 'string' && user);
    return list.length ? [...new Set(list)] : null;
  }

  verifyToken(deviceKey, token) {
    return this.#checkToken(deviceKey, token);
  }
}

export default DeviceTokenAuthorizer;
