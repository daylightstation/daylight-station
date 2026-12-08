/**
 * scanOutcomeBroadcast: what a scan did, said once on the `barcode-relay` topic
 * after the scan vocabulary answers.
 *
 * A physical reader has no screen, so the dispatcher's Outcome used to be
 * dropped. The phone's `/scan` page does have one: it waits a few seconds for
 * the outcome carrying its `eventId` and shows it beside the scan.
 *
 * The frame is `{type: 'scan-outcome', eventId, device, namespace, status, ok,
 * message}`. Scans themselves are broadcast on the same topic with no `type`
 * (see BarcodeFirmwareGateway), so a subscriber that reads `code` from every
 * frame must skip frames whose `type` is `scan-outcome`.
 */

export const SCAN_OUTCOME_TOPIC = 'barcode-relay';
export const SCAN_OUTCOME_TYPE = 'scan-outcome';
const MAX_MESSAGE = 200;

/**
 * @param {{eventId?: string, device?: string}} relay  the scan as the relay handed it on
 * @param {{domain?: string|null, status?: string, ok?: boolean, message?: string}|null} outcome
 */
export function scanOutcomeFrame(relay, outcome) {
  const message = typeof outcome?.message === 'string' ? outcome.message.slice(0, MAX_MESSAGE) : '';
  return {
    type: SCAN_OUTCOME_TYPE,
    eventId: relay?.eventId ?? null,
    device: relay?.device ?? null,
    namespace: outcome?.domain ?? null,
    status: typeof outcome?.status === 'string' ? outcome.status : 'unknown',
    ok: outcome?.ok !== false,
    message,
  };
}

/**
 * Wraps the scan dispatcher for the relay's `onScan`: dispatch, then broadcast
 * the answer. Never throws and never rejects; a failed dispatch is reported
 * through `onError` and broadcast as `status: 'failed'`.
 *
 * @param {object} deps
 * @param {(relay: object) => Promise<object>} deps.handleScan
 * @param {(topic: string, payload: object) => void} deps.broadcast
 * @param {(relay: object, err: unknown) => void} [deps.onError]
 * @returns {(relay: object) => Promise<void>}
 */
export function createScanOutcomeBroadcast({ handleScan, broadcast, onError = () => {} }) {
  const say = (relay, outcome) => {
    try { broadcast(SCAN_OUTCOME_TOPIC, scanOutcomeFrame(relay, outcome)); } catch (err) { onError(relay, err); }
  };
  return async (relay) => {
    let outcome;
    try {
      outcome = await handleScan(relay);
    } catch (err) {
      onError(relay, err);
      say(relay, { status: 'failed', ok: false, message: 'The scan could not be handled' });
      return;
    }
    say(relay, outcome);
  };
}

export default createScanOutcomeBroadcast;
