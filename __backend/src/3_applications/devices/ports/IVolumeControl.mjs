/**
 * IVolumeControl Port — hardware audio level for a device.
 *
 * Distinct from IOsControl (SSH `amixer`), which grew out of devices that have
 * a shell. This port is the seam for "something already on or beside the
 * device owns the audio level, and we ask it nicely": the kiosk app on a panel,
 * or a Home Assistant media_player for a TV.
 *
 * Levels are 0..100 for the caller's convenience. Implementations map that onto
 * whatever the hardware actually offers, which is rarely 100 steps —
 * `appliedIndex` / `maxIndex` report what it landed on so a caller can tell the
 * difference between "set to 55" and "set to the 10th of 18 notches".
 *
 * `stepVolume(direction)` is optional. An implementation that has it moves the
 * hardware one of its own notches without the level being known (a TV's
 * volume_up); one without it is stepped by reading the level and setting the
 * next notch.
 *
 * @module applications/devices/ports
 */

/**
 * @typedef {Object} VolumeControlResult
 * @property {boolean} ok
 * @property {number} [level] - The 0..100 level that was requested of the hardware
 * @property {number} [appliedIndex] - Hardware index actually selected, when known
 * @property {number} [maxIndex] - Hardware maximum index, when known
 * @property {string} [reason] - Why the hardware could not take the command ('off', 'unavailable')
 * @property {string} [error]
 */

/**
 * Check if object implements IVolumeControl
 * @param {any} obj
 * @returns {boolean}
 */
export function isVolumeControl(obj) {
  return (
    obj !== null &&
    typeof obj === 'object' &&
    typeof obj.setVolume === 'function' &&
    typeof obj.hasVolumeControl === 'function'
  );
}

/**
 * Assert that object implements IVolumeControl
 * @param {any} obj
 * @param {string} [context]
 * @throws {Error} if object doesn't implement interface
 */
export function assertVolumeControl(obj, context = 'VolumeControl') {
  if (!isVolumeControl(obj)) {
    throw new Error(`${context} must implement IVolumeControl interface`);
  }
}

export class IVolumeControl {
  async setVolume() { throw new Error('IVolumeControl.setVolume not implemented'); }
  async getVolume() { throw new Error('IVolumeControl.getVolume not implemented'); }
  hasVolumeControl() { return false; }
}

/**
 * Create a no-op volume control (for devices without this capability)
 * @returns {Object}
 */
export function createNoOpVolumeControl() {
  return {
    setVolume: async () => ({ ok: false, error: 'Volume control not configured' }),
    getVolume: async () => ({ ok: false, error: 'Volume control not configured' }),
    hasVolumeControl: () => false,
  };
}

export default {
  isVolumeControl,
  assertVolumeControl,
  createNoOpVolumeControl,
};
