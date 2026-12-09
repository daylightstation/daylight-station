import { JamcorderAdapterControl } from '../jamcorder/JamcorderAdapterControl.mjs';

/**
 * Pick the reset implementation for the household's MIDI adapter from its device
 * entry (hardware/devices.yml). An adapter we do not know how to reset gets a control
 * that says so, and the link recovery skips its reset rung.
 *
 * Adding an adapter type: implement IMidiAdapterControl and add a case here.
 *
 * @param {Object|null} device - the devices.yml entry, e.g. { type: midi-recorder, manufacturer: Jamcorder, host }
 * @returns {import('../../application/bridge/ports/IMidiAdapterControl.mjs').IMidiAdapterControl}
 */
export function createMidiAdapterControl(device, deps = {}) {
  const maker = String(device?.manufacturer ?? '').trim().toLowerCase();
  if (maker === 'jamcorder' && device?.host) return new JamcorderAdapterControl({ host: device.host, ...deps });
  return noReset(maker || String(device?.type ?? '') || 'unknown');
}

function noReset(kind) {
  return {
    describe: () => ({ kind, canReset: false }),
    reset: async () => ({ ok: false, error: 'adapter-cannot-reset', ms: 0 }),
  };
}

export default createMidiAdapterControl;
