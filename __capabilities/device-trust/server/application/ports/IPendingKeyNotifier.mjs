/**
 * IPendingKeyNotifier: tells the household's owner that a key waits for
 * confirmation. Best effort: the caller logs a failure and carries on.
 *
 * @module device-trust/application/ports/IPendingKeyNotifier
 */
export class IPendingKeyNotifier {
  /** @param {{deviceId: string, keyId: string, purpose: string, owner: string|null}} _key */
  async notifyPending(_key) { throw new Error('IPendingKeyNotifier.notifyPending must be implemented'); }
}
export default IPendingKeyNotifier;
