// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { EventBusScanFramePublisher, PHONE_SCAN_CLIENT_PREFIX } from './EventBusScanFramePublisher.mjs';
import { isScanFramePublisher } from '#apps/hardware/ports/IScanFramePublisher.mjs';

describe('EventBusScanFramePublisher', () => {
  it('injects the relay scan frame as a client message from phone-scan:<device>', () => {
    const eventBus = { publishAsClient: vi.fn() };
    const publisher = new EventBusScanFramePublisher({ eventBus });
    expect(isScanFramePublisher(publisher)).toBe(true);
    publisher.publishScan({ device: 'phone-scanner', route: 'nutribot', code: '012345678905', eventId: 'abc-1' });
    expect(eventBus.publishAsClient).toHaveBeenCalledWith(`${PHONE_SCAN_CLIENT_PREFIX}phone-scanner`, {
      source: 'barcode-relay', type: 'scan', device: 'phone-scanner', route: 'nutribot', code: '012345678905', eventId: 'abc-1',
    });
  });

  it('refuses a bus that cannot inject client messages', () => {
    expect(() => new EventBusScanFramePublisher({ eventBus: { broadcast() {} } })).toThrow(/publishAsClient/);
  });
});
