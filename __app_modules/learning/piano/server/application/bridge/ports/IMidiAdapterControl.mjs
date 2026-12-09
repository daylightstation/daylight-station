/**
 * The box between the instrument and the tablet (a MIDI router, a BLE-MIDI dongle,
 * a USB interface), as the link recovery sees it: something that may or may not be
 * able to reset itself. The supervisor asks for a reset; how a reset happens is the
 * adapter's business (a Jamcorder reboots over its REST API).
 *
 * Neither method throws: a failed reset is a normal step on the recovery ladder.
 */
export class IMidiAdapterControl {
  /**
   * @returns {{kind: string, canReset: boolean}} kind names the adapter in logs
   */
  describe() { throw new Error('IMidiAdapterControl.describe must be implemented'); }

  /**
   * Reset the adapter and wait until it answers again.
   * @returns {Promise<{ok: boolean, error: string|null, ms: number}>}
   */
  async reset() { throw new Error('IMidiAdapterControl.reset must be implemented'); }
}
