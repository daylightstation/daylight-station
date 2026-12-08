/**
 * Composition for the phone's NFC sticker taps (PhoneNfcTapIngress): the trigger
 * dispatch service and live registry this capability already built, the device
 * owner and device-trust proofs that the backend's composition root hands in.
 *
 * The `phone` reader location's secret is read from the live registry on every
 * tap, so a rotated secret needs no restart and nothing else holds it.
 *
 * @module device-dispatch/composition/phoneNfcTaps
 */
import { PhoneNfcTapIngress } from '../application/PhoneNfcTapIngress.mjs';

/**
 * @param {Object} deps
 * @param {{handleEvent: Function}} deps.triggerDispatchService
 * @param {Object} deps.triggerConfig - the live trigger registry (createTriggerApiRouter's)
 * @param {(deviceId: string) => string|null} deps.ownerOf
 * @param {{issueChallenge?: Function, verifyProof?: Function}|null} [deps.deviceProofs] - device trust
 * @param {string} [deps.location]
 * @param {Object} [deps.logger]
 */
export function createPhoneNfcTapIngress({
  triggerDispatchService, triggerConfig, ownerOf, deviceProofs = null, location = 'phone', logger = console,
}) {
  return new PhoneNfcTapIngress({
    triggerDispatchService,
    ownerOf,
    location,
    locationToken: () => {
      const locations = triggerConfig?.nfc?.locations;
      return locations && Object.hasOwn(locations, location) ? locations[location]?.auth_token ?? null : null;
    },
    issueChallenge: deviceProofs?.issueChallenge ?? null,
    verifyProof: deviceProofs?.verifyProof ?? null,
    logger,
  });
}

export default createPhoneNfcTapIngress;
