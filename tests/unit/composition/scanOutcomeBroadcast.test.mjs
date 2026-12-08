// @vitest-environment node
/**
 * The scan outcome broadcast: what a scan did, said once on `barcode-relay`
 * after the scan vocabulary answers. The phone's /scan page waits for it.
 */
import { describe, expect, it, vi } from 'vitest';
import {
  createScanOutcomeBroadcast, scanOutcomeFrame, SCAN_OUTCOME_TOPIC,
} from '#composition/modules/scanOutcomeBroadcast.mjs';
import { createBarcodeRelay } from '#apps/hardware/barcodeRelay.mjs';
import { BarcodeFirmwareGateway } from '#adapters/hardware/firmware/EventBusFirmwareRelayGateways.mjs';

const relay = { source: 'barcode-relay', device: 'phone-scanner', route: 'content', code: 'go:office:plex:1', eventId: 'e1', ts: 'x' };

describe('scanOutcomeBroadcast', () => {
  it('broadcasts the dispatcher outcome with the scan identity', async () => {
    const broadcast = vi.fn();
    const onScan = createScanOutcomeBroadcast({
      handleScan: async () => ({ domain: 'content', status: 'dispatched', ok: true, message: '', effect: { conversationId: 'not-shared' } }),
      broadcast,
    });
    await onScan(relay);
    expect(broadcast).toHaveBeenCalledWith(SCAN_OUTCOME_TOPIC, {
      type: 'scan-outcome', eventId: 'e1', device: 'phone-scanner', namespace: 'content', status: 'dispatched', ok: true, message: '',
    });
  });

  it('reports a refusal with its message, trimmed', () => {
    const frame = scanOutcomeFrame(relay, { domain: 'product', status: 'refused', ok: false, message: 'm'.repeat(500) });
    expect(frame).toMatchObject({ namespace: 'product', status: 'refused', ok: false });
    expect(frame.message).toHaveLength(200);
  });

  it('never rejects: a thrown dispatch is reported and broadcast as failed', async () => {
    const broadcast = vi.fn();
    const onError = vi.fn();
    const onScan = createScanOutcomeBroadcast({ handleScan: async () => { throw new Error('boom'); }, broadcast, onError });
    await expect(onScan(relay)).resolves.toBeUndefined();
    expect(onError).toHaveBeenCalledWith(relay, expect.any(Error));
    expect(broadcast.mock.calls[0][1]).toMatchObject({ type: 'scan-outcome', eventId: 'e1', status: 'failed', ok: false });
  });

  it('never rejects when the broadcast itself throws', async () => {
    const onError = vi.fn();
    const onScan = createScanOutcomeBroadcast({
      handleScan: async () => ({ status: 'dispatched' }), broadcast: () => { throw new Error('bus down'); }, onError,
    });
    await expect(onScan(relay)).resolves.toBeUndefined();
    expect(onError).toHaveBeenCalledTimes(1);
  });

  // The outcome is a broadcast, never a client message, so it cannot loop back
  // into the barcode ingress as a scan: the relay gateway reads only client
  // messages. Run the real gateway and relay with the broadcast wired as in app.mjs.
  it('does not feed back into the barcode ingress', async () => {
    const handlers = [];
    const broadcasts = [];
    const eventBus = {
      onClientMessage(fn) { handlers.push(fn); return () => {}; },
      publishAsClient(id, msg) { for (const h of handlers) h(id, msg); },
      broadcast(topic, payload) { broadcasts.push({ topic, payload }); },
      sendToClient: () => false,
    };
    const handleScan = vi.fn(async () => ({ domain: 'content', status: 'dispatched', ok: true }));
    const dayLog = { append: vi.fn(async () => {}) };
    createBarcodeRelay({
      relayGateway: new BarcodeFirmwareGateway({ eventBus, defaultDevice: 'barcode-relay', defaultRoute: 'content', timezone: 'UTC' }),
      onScan: createScanOutcomeBroadcast({ handleScan, broadcast: (t, p) => eventBus.broadcast(t, p) }),
      dayLog, logger: { info() {}, warn() {} },
    });
    eventBus.publishAsClient('relay', { source: 'barcode-relay', type: 'scan', device: 'phone-scanner', code: 'go:office:plex:1', eventId: 'e9' });
    await new Promise((r) => setImmediate(r));
    expect(handleScan).toHaveBeenCalledTimes(1);
    expect(dayLog.append).toHaveBeenCalledTimes(1);
    const outcomes = broadcasts.filter((b) => b.payload.type === 'scan-outcome');
    expect(outcomes).toHaveLength(1);
    expect(outcomes[0].payload).toMatchObject({ eventId: 'e9', device: 'phone-scanner', status: 'dispatched' });
    // The scan's own re-broadcast has no `type`; the outcome is told apart by it.
    expect(broadcasts.find((b) => b.payload.type === undefined)?.payload.code).toBe('go:office:plex:1');
  });
});
