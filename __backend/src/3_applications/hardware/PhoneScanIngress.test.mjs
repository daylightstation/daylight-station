// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PhoneScanIngress, MAX_CODE_LENGTH } from './PhoneScanIngress.mjs';
import { createBarcodeRelay } from './barcodeRelay.mjs';
import { BarcodeFirmwareGateway } from '#adapters/hardware/firmware/EventBusFirmwareRelayGateways.mjs';
import { EventBusScanFramePublisher } from '#adapters/hardware/firmware/EventBusScanFramePublisher.mjs';

const quiet = () => ({ info: vi.fn(), warn: vi.fn(), debug: vi.fn(), error: vi.fn() });

const DEVICES = {
  'content-barcode': { type: 'barcode-scanner', target_screen: 'living-room' },
  'phone-scanner': { type: 'barcode-scanner', transport: 'phone', owner: 'user_1', routes: ['content', 'nutribot'] },
  'kid-phone-scanner': { type: 'barcode-scanner', transport: 'phone', owner: 'user_2' },
  'living-room': { type: 'screen', owner: 'user_3' },
};

/** The bus as the gateway and the publisher see it: client messages in, broadcasts out. */
function makeBus() {
  const handlers = [];
  const broadcasts = [];
  return {
    broadcasts,
    onClientMessage(fn) { handlers.push(fn); return () => handlers.splice(handlers.indexOf(fn), 1); },
    publishAsClient(clientId, message) { for (const handler of [...handlers]) handler(clientId, message); },
    broadcast(topic, payload) { broadcasts.push({ topic, payload }); },
    sendToClient: vi.fn(() => false),
  };
}

function pipeline() {
  const eventBus = makeBus();
  const onScan = vi.fn();
  const dayLog = { append: vi.fn(async () => {}) };
  createBarcodeRelay({
    relayGateway: new BarcodeFirmwareGateway({ eventBus, defaultDevice: 'barcode-relay', defaultRoute: 'content', timezone: 'UTC' }),
    onScan, dayLog, logger: quiet(),
  });
  const ingress = new PhoneScanIngress({
    devices: () => DEVICES, publisher: new EventBusScanFramePublisher({ eventBus }), logger: quiet(),
  });
  return { eventBus, onScan, dayLog, ingress };
}

const settle = () => new Promise((resolve) => setImmediate(resolve));

describe('PhoneScanIngress: who may scan', () => {
  const publisher = { publishScan: vi.fn() };
  const ingress = new PhoneScanIngress({ devices: () => DEVICES, publisher, logger: quiet() });
  beforeEach(() => publisher.publishScan.mockClear());

  it('finds the phone scanner the user owns, with its routes in order', () => {
    expect(ingress.scannerFor('user_1')).toEqual({ device: 'phone-scanner', routes: ['content', 'nutribot'] });
    expect(ingress.scannerFor('user_2')).toEqual({ device: 'kid-phone-scanner', routes: ['content'] });
  });

  it('refuses a user with no phone scanner, and no user at all', () => {
    for (const userId of ['user_3', 'nobody', undefined, '']) {
      expect(ingress.submit({ userId, code: 'go:office:plex:1', scanId: 's1' })).toMatchObject({ ok: false, code: 'NO_SCANNER_FOR_USER' });
    }
    expect(publisher.publishScan).not.toHaveBeenCalled();
  });

  it('defaults to the first route and refuses a route the scanner does not list', () => {
    expect(ingress.submit({ userId: 'user_1', code: '012345678905', scanId: 's1' })).toMatchObject({ ok: true, route: 'content' });
    expect(ingress.submit({ userId: 'user_1', code: '012345678905', scanId: 's2', route: 'nutribot' })).toMatchObject({ ok: true, route: 'nutribot' });
    expect(ingress.submit({ userId: 'user_2', code: '012345678905', scanId: 's3', route: 'nutribot' })).toMatchObject({ ok: false, code: 'ROUTE_NOT_ALLOWED' });
    expect(ingress.submit({ userId: 'user_1', code: '012345678905', scanId: 's4', route: 'kitchen' })).toMatchObject({ ok: false, code: 'ROUTE_NOT_ALLOWED' });
    expect(publisher.publishScan).toHaveBeenCalledTimes(2);
  });

  it('refuses a code that is empty, too long or holds control characters, and a bad scanId', () => {
    const bad = [
      { code: '', scanId: 's1' }, { code: '   ', scanId: 's1' }, { code: 42, scanId: 's1' },
      { code: 'x'.repeat(MAX_CODE_LENGTH + 1), scanId: 's1' }, { code: 'go:a\nb', scanId: 's1' }, { code: 'a\u0000', scanId: 's1' },
      { code: 'ok', scanId: '' }, { code: 'ok', scanId: 'has space' }, { code: 'ok', scanId: 'x'.repeat(129) }, { code: 'ok' },
      { code: 'ok', scanId: 's1', format: 'QR CODE' },
    ];
    for (const input of bad) expect(ingress.submit({ userId: 'user_1', ...input })).toMatchObject({ ok: false, code: 'BAD_REQUEST' });
    expect(ingress.submit({ userId: 'user_1', code: 'x'.repeat(MAX_CODE_LENGTH), scanId: 's1', format: 'qr_code' })).toMatchObject({ ok: true });
    expect(publisher.publishScan).toHaveBeenCalledTimes(1);
  });

  it('reads the devices on every call, so a config change needs no restart', () => {
    let devices = {};
    const live = new PhoneScanIngress({ devices: () => devices, publisher, logger: quiet() });
    expect(live.scannerFor('user_1')).toBeNull();
    devices = DEVICES;
    expect(live.scannerFor('user_1')).toMatchObject({ device: 'phone-scanner' });
  });
});

describe('PhoneScanIngress: the physical scan path', () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-12-07T18:00:00.000Z')); });
  afterEach(() => vi.useRealTimers());

  it('reaches onScan exactly as the same scan from a relay on a socket would', async () => {
    const { eventBus, onScan, ingress } = pipeline();
    expect(ingress.submit({ userId: 'user_1', code: ' go:living-room:plex:594036 ', scanId: 'phone-1', route: 'content', format: 'qr_code' }))
      .toEqual({ ok: true, eventId: 'phone-1', device: 'phone-scanner', route: 'content' });
    // The same scan, as a relay board would send it on its own socket.
    eventBus.publishAsClient('relay-socket', {
      source: 'barcode-relay', type: 'scan', device: 'phone-scanner', route: 'content', code: 'go:living-room:plex:594036', eventId: 'relay-1',
    });
    await settle();
    expect(onScan).toHaveBeenCalledTimes(2);
    const [fromPhone] = onScan.mock.calls[0];
    const [fromRelay] = onScan.mock.calls[1];
    expect({ ...fromPhone, eventId: null }).toEqual({ ...fromRelay, eventId: null });
    expect(fromPhone).toMatchObject({ source: 'barcode-relay', device: 'phone-scanner', route: 'content', code: 'go:living-room:plex:594036', eventId: 'phone-1', eventIdOrigin: 'device' });
    // Re-broadcast on the barcode-relay topic like any scan.
    expect(eventBus.broadcasts.map((b) => b.topic)).toEqual(['barcode-relay', 'barcode-relay']);
  });

  it('writes the day log under the phone scanner and absorbs a retried POST', async () => {
    const { onScan, dayLog, ingress } = pipeline();
    const first = ingress.submit({ userId: 'user_1', code: '012345678905', scanId: 'retry-1', route: 'nutribot' });
    const retried = ingress.submit({ userId: 'user_1', code: '012345678905', scanId: 'retry-1', route: 'nutribot' });
    await settle();
    expect(first.ok && retried.ok).toBe(true);
    expect(onScan).toHaveBeenCalledTimes(1);
    expect(dayLog.append).toHaveBeenCalledTimes(1);
    expect(dayLog.append.mock.calls[0][0]).toBe('phone-scanner');
    expect(dayLog.append.mock.calls[0][1]).toMatchObject({ code: '012345678905' });
  });

  it('acts on two scans of the same code with different scanIds', async () => {
    const { onScan, ingress } = pipeline();
    ingress.submit({ userId: 'user_1', code: '9780064401517', scanId: 'a' });
    ingress.submit({ userId: 'user_1', code: '9780064401517', scanId: 'b' });
    await settle();
    expect(onScan).toHaveBeenCalledTimes(2);
  });
});
