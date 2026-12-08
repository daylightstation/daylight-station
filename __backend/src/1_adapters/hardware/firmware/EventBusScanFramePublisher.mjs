/**
 * EventBusScanFramePublisher: a scan that arrived over HTTP (the phone's
 * `/scan` page) enters the event bus as the frame a barcode relay sends on its
 * socket. `publishAsClient` runs it through the same authorizer and client
 * handlers, so `BarcodeFirmwareGateway` cannot tell it from a physical reader.
 *
 * The sender id is `phone-scan:<device>`. It has no socket, so the gateway's
 * `scan-ack` reply goes nowhere, which is intended: the HTTP response is the
 * phone's acknowledgement.
 */
import { IScanFramePublisher } from '#apps/hardware/ports/IScanFramePublisher.mjs';

export const PHONE_SCAN_CLIENT_PREFIX = 'phone-scan:';

export class EventBusScanFramePublisher extends IScanFramePublisher {
  #eventBus;
  constructor({ eventBus }) {
    super();
    if (typeof eventBus?.publishAsClient !== 'function') {
      throw new Error('EventBusScanFramePublisher requires eventBus.publishAsClient');
    }
    this.#eventBus = eventBus;
  }

  publishScan({ device, route, code, eventId }) {
    this.#eventBus.publishAsClient(`${PHONE_SCAN_CLIENT_PREFIX}${device}`, {
      source: 'barcode-relay', type: 'scan', device, route, code, eventId,
    });
  }
}

export default EventBusScanFramePublisher;
