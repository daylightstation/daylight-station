import { describe, it, expect, vi } from 'vitest';
import { createHomeAutomationAdapters } from './composition.mjs';

const logger = () => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() });
const httpClient = () => ({ get: vi.fn(async () => ({ ok: true, status: 200, data: { status: 'OK' } })) });

describe('home-control adapters', () => {
  it('builds no kiosk adapter: every kiosk is driven through its devices.yml content_control', () => {
    const adapters = createHomeAutomationAdapters({ logger: logger(), httpClient: httpClient() });
    expect(adapters).not.toHaveProperty('kioskAdapter');
  });

  it('builds the tasker adapter with the http client', () => {
    const adapters = createHomeAutomationAdapters({ logger: logger(), httpClient: httpClient(), tasker: { host: 'tasker.test', port: 1821 } });
    expect(adapters.taskerAdapter).not.toBeNull();
  });

  it('does not throw when a tasker host is configured and no http client was given', () => {
    const log = logger();
    let adapters;
    expect(() => {
      adapters = createHomeAutomationAdapters({ logger: log, tasker: { host: 'tasker.test', port: 1821 } });
    }).not.toThrow();
    expect(adapters.taskerAdapter).toBeNull();
    expect(log.warn).toHaveBeenCalledWith('homeAutomation.tasker.disabled', { reason: 'no http client' });
  });
});
