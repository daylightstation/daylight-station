/**
 * IDeviceAuthorizer: what the household knows about a phone that calls the
 * location API: the users it may report for, and whether the token it
 * presented is its own.
 *
 * @module location/application/ports/IDeviceAuthorizer
 */
export class IDeviceAuthorizer {
  /**
   * The users a household device may send location for, or null when it has no location binding.
   * @param {string} _deviceKey - the device's key in the household devices file
   * @returns {string[]|null}
   */
  boundUsers(_deviceKey) { throw new Error('IDeviceAuthorizer.boundUsers must be implemented'); }

  /**
   * Whether `token` is the device's own token.
   * @param {string} _deviceKey
   * @param {string} _token
   * @returns {true|string} true, or the reason it is not (never the token)
   */
  verifyToken(_deviceKey, _token) { throw new Error('IDeviceAuthorizer.verifyToken must be implemented'); }
}
export default IDeviceAuthorizer;
