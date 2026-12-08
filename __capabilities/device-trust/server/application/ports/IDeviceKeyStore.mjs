/**
 * IDeviceKeyStore: the household's device keys. Every call throws when the store
 * exists but cannot be read or written; an absent store holds no keys.
 *
 * @module device-trust/application/ports/IDeviceKeyStore
 */
export class IDeviceKeyStore {
  /**
   * @param {string|null} [_deviceId] - one device's keys, or every key when null
   * @returns {Promise<import('../../domain/DeviceKey.mjs').DeviceKey[]>}
   */
  async list(_deviceId) { throw new Error('IDeviceKeyStore.list must be implemented'); }

  /** @returns {Promise<import('../../domain/DeviceKey.mjs').DeviceKey|null>} */
  async get(_deviceId, _keyId) { throw new Error('IDeviceKeyStore.get must be implemented'); }

  /**
   * Write these keys in one write; each replaces the key with its device and key id.
   * @param {import('../../domain/DeviceKey.mjs').DeviceKey[]} _keys
   */
  async saveAll(_keys) { throw new Error('IDeviceKeyStore.saveAll must be implemented'); }
}
export default IDeviceKeyStore;
