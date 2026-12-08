/**
 * IDeviceTrustPolicySource: the household's device-trust config, read when a key
 * enrolls. `allowedPackages`: the app packages whose keys may enroll.
 * `allowedSigners`: SHA-256 digests (hex) of the certificates those apps may be
 * signed with. Either empty refuses every enrollment.
 *
 * @module device-trust/application/ports/IDeviceTrustPolicySource
 */
export class IDeviceTrustPolicySource {
  /** @returns {{allowedPackages: string[], allowedSigners: string[]}} */
  read() { throw new Error('IDeviceTrustPolicySource.read must be implemented'); }
}
export default IDeviceTrustPolicySource;
