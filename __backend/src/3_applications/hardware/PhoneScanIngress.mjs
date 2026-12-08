/**
 * PhoneScanIngress: a code read by the phone's camera (the `/scan` page) enters
 * the house as a scan from a declared barcode reader, never as a request of its
 * own kind.
 *
 * The reader is a `devices.yml` entry with `type: barcode-scanner`,
 * `transport: phone` and `owner: <user id>`. The signed-in user must own one;
 * there is no fallback reader, so an unknown user or a user without a phone
 * scanner is refused. The entry's `routes` list says which reader routes the
 * phone may pick (`content`, `nutribot`); the first is the default.
 *
 * Once accepted, the scan is handed to the bus through `IScanFramePublisher` as
 * the frame a physical relay sends. From there it is the physical path:
 * `BarcodeFirmwareGateway` stamps it, `createBarcodeRelay` dedupes a repeated
 * device id and writes the day log under the reader's id, and the scan
 * vocabulary (`scanDispatch.handleScan`) decides what it means. The page makes
 * `scanId` once per decode, so a retried POST is absorbed by the relay's
 * replay dedupe rather than acted on twice.
 *
 * @module applications/hardware/PhoneScanIngress
 */
import { isScanFramePublisher } from './ports/IScanFramePublisher.mjs';

export const PHONE_SCAN_ROUTES = Object.freeze(['content', 'nutribot']);
export const MAX_CODE_LENGTH = 512;
const SCAN_ID = /^[a-zA-Z0-9_-]{1,128}$/;
const FORMAT = /^[a-z0-9_]{1,32}$/;
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/;

const refuse = (code, message) => ({ ok: false, code, message });

/**
 * @param {object} deps
 * @param {() => Record<string, object>} deps.devices  household devices by id, read per call
 * @param {import('./ports/IScanFramePublisher.mjs').IScanFramePublisher} deps.publisher
 * @param {object} [deps.logger]
 */
export class PhoneScanIngress {
  #devices; #publisher; #logger;

  constructor({ devices, publisher, logger = console }) {
    if (typeof devices !== 'function') throw new Error('PhoneScanIngress requires devices()');
    if (!isScanFramePublisher(publisher)) throw new Error('PhoneScanIngress requires an IScanFramePublisher');
    this.#devices = devices;
    this.#publisher = publisher;
    this.#logger = logger;
  }

  /**
   * The phone scanner the user owns, or null.
   * @param {string|null|undefined} userId
   * @returns {{device: string, routes: string[]}|null}
   */
  scannerFor(userId) {
    if (typeof userId !== 'string' || !userId) return null;
    const devices = this.#devices() || {};
    for (const [id, device] of Object.entries(devices)) {
      if (device?.type !== 'barcode-scanner' || device.transport !== 'phone' || device.owner !== userId) continue;
      const declared = Array.isArray(device.routes) ? device.routes : [];
      const routes = declared.filter((route, i) => PHONE_SCAN_ROUTES.includes(route) && declared.indexOf(route) === i);
      return { device: id, routes: routes.length ? routes : ['content'] };
    }
    return null;
  }

  /**
   * @param {{userId?: string, code?: unknown, scanId?: unknown, route?: unknown, format?: unknown}} input
   * @returns {{ok: true, eventId: string, device: string, route: string}
   *   | {ok: false, code: 'BAD_REQUEST'|'NO_SCANNER_FOR_USER'|'ROUTE_NOT_ALLOWED', message: string}}
   */
  submit({ userId, code, scanId, route, format } = {}) {
    const text = typeof code === 'string' ? code.trim() : '';
    if (!text || text.length > MAX_CODE_LENGTH || CONTROL.test(text)) {
      return refuse('BAD_REQUEST', `code must be 1 to ${MAX_CODE_LENGTH} printable characters`);
    }
    if (typeof scanId !== 'string' || !SCAN_ID.test(scanId)) {
      return refuse('BAD_REQUEST', 'scanId must be 1 to 128 letters, digits, "-" or "_"');
    }
    if (format != null && (typeof format !== 'string' || !FORMAT.test(format))) {
      return refuse('BAD_REQUEST', 'format must be a barcode format name');
    }

    const scanner = this.scannerFor(userId);
    if (!scanner) {
      this.#logger.warn?.('scan.phone.no_scanner', { user: userId ?? null });
      return refuse('NO_SCANNER_FOR_USER', 'No phone scanner is set up for this user');
    }
    const chosen = route == null || route === '' ? scanner.routes[0] : route;
    if (!scanner.routes.includes(chosen)) {
      this.#logger.warn?.('scan.phone.route_refused', { device: scanner.device, route: String(chosen) });
      return refuse('ROUTE_NOT_ALLOWED', `This scanner cannot send to ${String(chosen)}`);
    }

    this.#publisher.publishScan({ device: scanner.device, route: chosen, code: text, eventId: scanId });
    this.#logger.info?.('scan.phone.accepted', { device: scanner.device, route: chosen, eventId: scanId, format: format ?? null });
    return { ok: true, eventId: scanId, device: scanner.device, route: chosen };
  }
}

export default PhoneScanIngress;
