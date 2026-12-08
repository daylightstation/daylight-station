/**
 * IScanFramePublisher: hands one scan to the barcode ingress as if a reader on
 * the event bus had sent it, so it takes the same path as a physical scan (the
 * relay gateway, replay dedupe, the day log, the scan vocabulary).
 *
 * `publishScan({ device, route, code, eventId })` returns nothing: the ingress
 * answers on its own channel (the `barcode-relay` topic), never to the caller.
 */
export class IScanFramePublisher {
  publishScan(_scan) { throw new Error('publishScan must be implemented'); }
}
export function isScanFramePublisher(value) {
  return value != null && typeof value.publishScan === 'function';
}
export default IScanFramePublisher;
