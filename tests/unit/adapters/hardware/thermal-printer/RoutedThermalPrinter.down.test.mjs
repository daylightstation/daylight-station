import { describe, it, expect, vi } from 'vitest';
import { ThermalPrinterRegistry } from '#adapters/hardware/thermal-printer/ThermalPrinterRegistry.mjs';
import { ThermalPrinterAdapter } from '#adapters/hardware/thermal-printer/ThermalPrinterAdapter.mjs';

const quiet = { info() {}, warn() {}, error() {}, debug() {} };
const adapter = (outcome) => ({ getHost: () => 'h', getPort: () => 9100, print: async () => outcome });

describe('a printer that did not take a job', () => {
  it('is reported with its faults, and the job still fails over', async () => {
    const onPrinterDown = vi.fn();
    const registry = new ThermalPrinterRegistry({ logger: quiet, onPrinterDown });
    registry.register('desk', adapter({ dispatched: false, verification: 'faulted', faults: ['link_slow'] }), { fallback: ['hall'] });
    registry.register('hall', adapter({ dispatched: true, verified: true }));
    await expect(registry.resolve('desk').print({})).resolves.toMatchObject({ printedOn: 'hall', failedOver: true });
    expect(onPrinterDown).toHaveBeenCalledExactlyOnceWith({ printer: 'desk', faults: ['link_slow'] });
  });

  it('cannot break printing if the listener throws', async () => {
    const registry = new ThermalPrinterRegistry({ logger: quiet, onPrinterDown: () => { throw new Error('boom'); } });
    registry.register('desk', adapter({ dispatched: false }), { fallback: ['hall'] });
    registry.register('hall', adapter({ dispatched: true }));
    await expect(registry.resolve('desk').print({})).resolves.toMatchObject({ printedOn: 'hall' });
  });
});

describe('ThermalPrinterAdapter.exclusive', () => {
  it('holds queued jobs until the work is done', async () => {
    const order = [];
    const printer = new ThermalPrinterAdapter({ host: '192.0.2.1' }, {
      logger: quiet,
      createTransport: () => ({ open: (cb) => { order.push('job-open'); cb(new Error('off')); }, close() {} }),
    });
    let finish;
    const held = printer.exclusive(() => new Promise((resolve) => { order.push('work'); finish = resolve; }));
    const job = printer.print({ items: [] });
    await new Promise((r) => setTimeout(r, 700));
    expect(order).toEqual(['work']);
    finish();
    await held;
    await job;
    expect(order).toEqual(['work', 'job-open']);
  });

  it('keeps the queue usable when the work throws', async () => {
    const printer = new ThermalPrinterAdapter({ host: '192.0.2.1' }, { logger: quiet });
    await expect(printer.exclusive(async () => { throw new Error('boom'); })).rejects.toThrow('boom');
    await expect(printer.exclusive(async () => 'ok')).resolves.toBe('ok');
  });
});
