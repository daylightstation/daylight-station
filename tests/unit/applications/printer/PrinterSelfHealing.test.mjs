import { describe, it, expect, vi } from 'vitest';
import { PrinterSelfHealing } from '#apps/printer/PrinterSelfHealing.mjs';

function setup({ statuses = [{ success: true, answered: 4 }], setPower } = {}) {
  const events = [];
  let now = 1_000_000;
  const printer = {
    exclusive: vi.fn(async (work) => { events.push('hold'); const out = await work(); events.push('release'); return out; }),
    getStatus: vi.fn(async () => (statuses.length > 1 ? statuses.shift() : statuses[0])),
  };
  const power = { setPower: vi.fn(setPower ?? (async (on) => { events.push(on ? 'on' : 'off'); })) };
  const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
  const healing = new PrinterSelfHealing({
    switches: new Map([['desk', power]]),
    printer: () => printer,
    clock: () => now,
    sleep: async (ms) => { now += ms; },
    logger,
  });
  return { healing, power, printer, logger, events, advance: (ms) => { now += ms; } };
}
const logged = (fn) => fn.mock.calls.map(([event]) => event);

describe('PrinterSelfHealing', () => {
  it('power cycles a printer that stopped answering, while holding its job queue', async () => {
    const { healing, events, logger } = setup();
    await expect(healing.onPrinterDown({ printer: 'desk', faults: ['link_slow'] })).resolves.toBe('recovered');
    expect(events).toEqual(['hold', 'off', 'on', 'release']);
    expect(logged(logger.info)).toContain('printer.selfheal.recovered');
  });

  it('power cycles an unreachable printer (no faults reported at all)', async () => {
    const { healing } = setup();
    await expect(healing.onPrinterDown({ printer: 'desk', faults: null })).resolves.toBe('recovered');
  });

  it.each([['no_paper'], ['cover_open'], ['cutter']])('leaves a %s fault for a person', async (fault) => {
    const { healing, power } = setup();
    await expect(healing.onPrinterDown({ printer: 'desk', faults: ['offline', fault] })).resolves.toBe('not-restartable');
    expect(power.setPower).not.toHaveBeenCalled();
  });

  it('ignores a printer with no power switch', async () => {
    const { healing, power } = setup();
    await expect(healing.onPrinterDown({ printer: 'attic', faults: null })).resolves.toBe('no-switch');
    expect(power.setPower).not.toHaveBeenCalled();
  });

  it('runs one cycle at a time', async () => {
    const { healing, power } = setup();
    const first = healing.onPrinterDown({ printer: 'desk', faults: null });
    await expect(healing.onPrinterDown({ printer: 'desk', faults: null })).resolves.toBe('in-progress');
    await first;
    expect(power.setPower).toHaveBeenCalledTimes(2);
  });

  it('waits between cycles and gives up after two in an hour', async () => {
    const { healing, advance, logger } = setup();
    const down = () => healing.onPrinterDown({ printer: 'desk', faults: null });
    await down();
    await expect(down()).resolves.toBe('cooling-down');
    advance(11 * 60_000);
    await expect(down()).resolves.toBe('recovered');
    advance(11 * 60_000);
    await expect(down()).resolves.toBe('gave-up');
    await expect(down()).resolves.toBe('gave-up');
    expect(logged(logger.error).filter((e) => e === 'printer.selfheal.gave-up')).toHaveLength(1);
    advance(60 * 60_000);
    await expect(down()).resolves.toBe('recovered');
  });

  it('keeps asking while the printer boots', async () => {
    const { healing, printer } = setup({ statuses: [{ success: false }, { success: true, answered: 0 }, { success: true, answered: 4 }] });
    await expect(healing.onPrinterDown({ printer: 'desk', faults: null })).resolves.toBe('recovered');
    expect(printer.getStatus).toHaveBeenCalledTimes(3);
  });

  it('says so when the printer never comes back', async () => {
    const { healing, logger } = setup({ statuses: [{ success: false }] });
    await expect(healing.onPrinterDown({ printer: 'desk', faults: null })).resolves.toBe('still-down');
    expect(logged(logger.warn)).toContain('printer.selfheal.still-down');
  });

  it('retries turning the power back on, and reports a printer left off', async () => {
    const calls = [];
    const { healing, logger } = setup({ setPower: async (on) => { calls.push(on); if (on) throw new Error('hub down'); } });
    await expect(healing.onPrinterDown({ printer: 'desk', faults: null })).resolves.toBe('switch-failed');
    expect(calls).toEqual([false, true, true, true]);
    expect(logged(logger.error)).toContain('printer.selfheal.left-off');
  });

  it('still turns power on when turning it off failed', async () => {
    const calls = [];
    const { healing } = setup({ setPower: async (on) => { calls.push(on); if (!on) throw new Error('timeout'); } });
    await expect(healing.onPrinterDown({ printer: 'desk', faults: null })).resolves.toBe('switch-failed');
    expect(calls).toEqual([false, true]);
  });
});
