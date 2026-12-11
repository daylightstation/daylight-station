/**
 * PrinterSelfHealing — power cycles a printer that stopped taking jobs.
 *
 * Told when a printer did not take a job (the job itself has already moved on
 * to a fallback). Only silence or a bad link is worth a restart: paper out, an
 * open cover or a cutter error need a person. Restarts are rationed, so a
 * printer that a restart cannot fix is not cycled all day.
 *
 * Needs per printer: a power switch (IPrinterPower) and the printer itself
 * (`exclusive(work)` so power is never cut under a job, `getStatus()`). Waits
 * through `sleep(ms)`, which composition wires to the IApplicationScheduler.
 */

const RESTARTABLE_FAULTS = new Set(['link_slow', 'offline']);
const HOUR_MS = 60 * 60 * 1000;
const ON_ATTEMPTS = 3;

export class PrinterSelfHealing {
  #switches; #printer; #clock; #sleep; #logger;
  #offMs; #bootTimeoutMs; #pollMs; #minGapMs; #maxPerHour;
  #running = new Set();
  #cycles = new Map();
  #gaveUp = new Set();

  constructor({
    switches, printer, logger = console,
    clock = () => Date.now(),
    sleep,
    offMs = 10_000, bootTimeoutMs = 90_000, pollMs = 5_000,
    minGapMs = 10 * 60 * 1000, maxPerHour = 2,
  }) {
    if (typeof sleep !== 'function') throw new TypeError('PrinterSelfHealing requires sleep');
    this.#switches = switches;
    this.#printer = printer;
    this.#logger = logger;
    this.#clock = clock;
    this.#sleep = sleep;
    this.#offMs = offMs;
    this.#bootTimeoutMs = bootTimeoutMs;
    this.#pollMs = pollMs;
    this.#minGapMs = minGapMs;
    this.#maxPerHour = maxPerHour;
  }

  /**
   * @param {{ printer: string, faults: string[]|null }} event
   * @returns {Promise<'recovered'|'still-down'|'switch-failed'|'no-switch'|'not-restartable'|'in-progress'|'cooling-down'|'gave-up'>}
   */
  async onPrinterDown({ printer: name, faults = null }) {
    const power = this.#switches.get(name);
    if (!power) return 'no-switch';
    if (faults?.some((fault) => !RESTARTABLE_FAULTS.has(fault))) return 'not-restartable';
    if (this.#running.has(name)) return 'in-progress';

    const now = this.#clock();
    const recent = (this.#cycles.get(name) ?? []).filter((at) => now - at < HOUR_MS);
    if (recent.length >= this.#maxPerHour) {
      if (!this.#gaveUp.has(name)) {
        this.#gaveUp.add(name);
        this.#logger.error?.('printer.selfheal.gave-up', { printer: name, faults, cyclesLastHour: recent.length });
      }
      return 'gave-up';
    }
    this.#gaveUp.delete(name);
    if (recent.length && now - recent.at(-1) < this.#minGapMs) return 'cooling-down';

    this.#cycles.set(name, [...recent, now]);
    this.#running.add(name);
    try {
      return await this.#cycle(name, power, faults);
    } catch (error) {
      this.#logger.error?.('printer.selfheal.error', { printer: name, error: error.message });
      return 'switch-failed';
    } finally {
      this.#running.delete(name);
    }
  }

  async #cycle(name, power, faults) {
    const printer = this.#printer(name);
    const startedAt = this.#clock();
    this.#logger.warn?.('printer.selfheal.power-cycle', { printer: name, faults });
    return printer.exclusive(async () => {
      let offFailed = null;
      try {
        await power.setPower(false);
        await this.#sleep(this.#offMs);
      } catch (error) {
        offFailed = error;
      }
      // Whatever happened above, the printer must not be left without power.
      const onFailed = await this.#restorePower(power);
      if (onFailed) {
        this.#logger.error?.('printer.selfheal.left-off', { printer: name, error: onFailed.message });
        return 'switch-failed';
      }
      if (offFailed) {
        this.#logger.error?.('printer.selfheal.error', { printer: name, error: offFailed.message });
        return 'switch-failed';
      }

      const deadline = this.#clock() + this.#bootTimeoutMs;
      while (this.#clock() < deadline) {
        await this.#sleep(this.#pollMs);
        const status = await printer.getStatus(this.#pollMs);
        if (status?.success && status.answered > 0) {
          this.#logger.info?.('printer.selfheal.recovered', { printer: name, ms: this.#clock() - startedAt });
          return 'recovered';
        }
      }
      this.#logger.warn?.('printer.selfheal.still-down', { printer: name, ms: this.#clock() - startedAt });
      return 'still-down';
    });
  }

  async #restorePower(power) {
    let failure = null;
    for (let attempt = 1; attempt <= ON_ATTEMPTS; attempt += 1) {
      try {
        await power.setPower(true);
        return null;
      } catch (error) {
        failure = error;
        if (attempt < ON_ATTEMPTS) await this.#sleep(this.#pollMs);
      }
    }
    return failure;
  }
}

export default PrinterSelfHealing;
