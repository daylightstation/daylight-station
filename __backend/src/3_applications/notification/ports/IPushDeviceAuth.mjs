/**
 * Port: is this really the recipient's device? Checked on every `push.hello`
 * and every action press. InboxTokenPushDeviceAuth checks a hello against the
 * device's inbox token and owner, and, once the device holds an active
 * device-trust key, against a signature by that key; a press always needs one.
 */
export class IPushDeviceAuth {
  /**
   * @returns {Promise<{ok: true}|{ok: false, reason: string, challenge?: {id: string, nonce: string, expiresAt: string}}>}
   *   A refusal with a challenge asks the device to say hello again, signed against it.
   */
  async allowHello(connectionId, message) { throw new Error('IPushDeviceAuth.allowHello must be implemented'); }

  /** The connection closed: forget what it proved. */
  forgetConnection(connectionId) { throw new Error('IPushDeviceAuth.forgetConnection must be implemented'); }

  /**
   * @param {{notificationId: string, actionId: string, reply: string|null, username: string|null, deviceId?: string, proof?: Object}} press
   * @param {{context: string, subject: string, needs: 'device'|'biometric', decision: Object|null}|null} [requirement] -
   *   what the owning handler needs proven; null for the generic `notification:press` proof
   * @returns {Promise<{ok: true, actor: {deviceId: string, userId: string|null, keyId: string, biometric: boolean}}|{ok: false, code: string}>}
   */
  async allowPress(press, requirement = null) { throw new Error('IPushDeviceAuth.allowPress must be implemented'); }
}
