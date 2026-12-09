import os from 'node:os';
import { IConversionLoadProbe } from '../../application/ports/IConversionLoadProbe.mjs';

/**
 * The encoder's load for capacity admission: the provider's count of running
 * video encodes (injected by composition, e.g. PlexTranscodeCensus) and the
 * host's one-minute load per core.
 *
 * On the play path, so it is bounded: the encode count is cached for
 * `cacheMs` (concurrent plays share one in-flight read) and a read that has
 * not answered by `deadlineMs` counts as unknown. Load average in a Linux
 * container is the host's (it is not namespaced), which is the machine the
 * encoder runs on when the media server shares the host.
 */
export class ConversionLoadProbe extends IConversionLoadProbe {
  #countActiveEncodes;
  #loadAverage;
  #cpuCount;
  #cacheMs;
  #deadlineMs;
  #nowMs;
  #logger;
  #cached = null;
  #inFlight = null;

  /**
   * @param {object} deps
   * @param {(() => Promise<number|null>)|null} [deps.countActiveEncodes]  null = unknown
   * @param {() => number[]} [deps.loadAverage]
   * @param {() => number} [deps.cpuCount]
   * @param {number} [deps.cacheMs]
   * @param {number} [deps.deadlineMs]
   * @param {() => number} [deps.nowMs]
   * @param {object} [deps.logger]
   */
  constructor({
    countActiveEncodes = null,
    loadAverage = () => os.loadavg(),
    cpuCount = () => (typeof os.availableParallelism === 'function' ? os.availableParallelism() : os.cpus().length),
    cacheMs = 5_000,
    deadlineMs = 1_000,
    nowMs = () => Date.now(),
    logger = console,
  } = {}) {
    super();
    this.#countActiveEncodes = typeof countActiveEncodes === 'function' ? countActiveEncodes : null;
    this.#loadAverage = loadAverage;
    this.#cpuCount = cpuCount;
    this.#cacheMs = cacheMs;
    this.#deadlineMs = deadlineMs;
    this.#nowMs = nowMs;
    this.#logger = logger;
  }

  async read() {
    const activeEncodes = await this.#encodes();
    return { activeEncodes, loadPerCore: this.#loadPerCore() };
  }

  #loadPerCore() {
    try {
      const one = this.#loadAverage()?.[0];
      const cores = this.#cpuCount();
      if (!Number.isFinite(one) || one < 0 || !Number.isFinite(cores) || cores <= 0) return null;
      return Math.round((one / cores) * 100) / 100;
    } catch {
      return null;
    }
  }

  async #encodes() {
    if (!this.#countActiveEncodes) return null;
    const now = this.#nowMs();
    if (this.#cached && now - this.#cached.at < this.#cacheMs) return this.#cached.value;
    this.#inFlight ??= this.#countWithDeadline().then((value) => {
      // An unknown answer is not cached: the next play asks again.
      if (value != null) this.#cached = { at: this.#nowMs(), value };
      return value;
    }).finally(() => { this.#inFlight = null; });
    return this.#inFlight;
  }

  async #countWithDeadline() {
    let timer;
    const deadline = new Promise((resolve) => { timer = setTimeout(() => resolve('deadline'), this.#deadlineMs); });
    try {
      const value = await Promise.race([Promise.resolve().then(() => this.#countActiveEncodes()), deadline]);
      if (value === 'deadline') {
        this.#logger.warn?.('playback.admission.census-timeout', { deadlineMs: this.#deadlineMs });
        return null;
      }
      return Number.isSafeInteger(value) && value >= 0 ? value : null;
    } catch (error) {
      this.#logger.warn?.('playback.admission.census-failed', { error: error?.message ?? String(error) });
      return null;
    } finally {
      clearTimeout(timer);
    }
  }
}

export default ConversionLoadProbe;
