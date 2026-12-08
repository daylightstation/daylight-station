/**
 * IDeviceDirectory: what device trust needs from the household's device file: a
 * device's owner (the user its proofs speak for) and whether a caller holds the
 * device's own credential (its inbox token).
 *
 * @module device-trust/application/ports/IDeviceDirectory
 */
export class IDeviceDirectory {
  /** @returns {string|null} the device's `owner:` */
  ownerOf(_deviceId) { throw new Error('IDeviceDirectory.ownerOf must be implemented'); }

  /** @returns {true|string} true, or why the token is refused (never the token) */
  checkToken(_deviceId, _token) { throw new Error('IDeviceDirectory.checkToken must be implemented'); }
}
export default IDeviceDirectory;
