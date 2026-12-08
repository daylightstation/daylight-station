/**
 * Port: is this really the recipient's device? Checked on every `push.hello`
 * and every action press. InboxTokenPushDeviceAuth checks a hello against the
 * device's inbox token and owner, and refuses every press: a press needs a
 * device-key signature, which replaces it without touching callers.
 */
export class IPushDeviceAuth {
  /** @returns {boolean} */
  allowHello(connectionId, message) { throw new Error('IPushDeviceAuth.allowHello must be implemented'); }
  /** @returns {boolean} */
  allowPress(press) { throw new Error('IPushDeviceAuth.allowPress must be implemented'); }
}
