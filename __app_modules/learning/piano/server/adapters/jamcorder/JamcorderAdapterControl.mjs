import { IMidiAdapterControl } from '../../application/bridge/ports/IMidiAdapterControl.mjs';

const REBOOT_PATH = '/api/system/reboot';
const READY_PATH = '/api/bluetooth/state/get';
const DEFAULT_TIMEOUT_MS = 8_000;
/** It answers again about 15 s after a reboot; give it room. */
const DEFAULT_READY_BUDGET_MS = 60_000;
/** Ask too early and the old process may still answer: let it go down first. */
const DEFAULT_DOWN_GRACE_MS = 5_000;
const DEFAULT_POLL_MS = 3_000;

const realSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * A Jamcorder (MIDI router and recorder) reset by rebooting it over its REST API.
 * The reboot drops every BLE-MIDI client; the tablet reconnects when it advertises
 * again. After a reboot the instrument on its USB port may stay silent until the
 * instrument itself is power-cycled (seen 2026-12-09): that is the ladder's next rung.
 */
export class JamcorderAdapterControl extends IMidiAdapterControl {
  #base; #fetchImpl; #timeoutMs; #readyBudgetMs; #downGraceMs; #pollMs; #sleep; #clock;

  constructor({
    host, fetchImpl = globalThis.fetch, timeoutMs = DEFAULT_TIMEOUT_MS,
    readyBudgetMs = DEFAULT_READY_BUDGET_MS, downGraceMs = DEFAULT_DOWN_GRACE_MS,
    pollMs = DEFAULT_POLL_MS, sleep = realSleep, clock = Date,
  } = {}) {
    super();
    if (!host) throw new Error('JamcorderAdapterControl requires host');
    if (typeof fetchImpl !== 'function') throw new Error('JamcorderAdapterControl requires fetchImpl');
    this.#base = (/^https?:\/\//i.test(host) ? host : `http://${host}`).replace(/\/+$/, '');
    this.#fetchImpl = fetchImpl;
    this.#timeoutMs = timeoutMs;
    this.#readyBudgetMs = readyBudgetMs;
    this.#downGraceMs = downGraceMs;
    this.#pollMs = pollMs;
    this.#sleep = sleep;
    this.#clock = clock;
  }

  describe() { return { kind: 'jamcorder', canReset: true }; }

  async reset() {
    const t0 = this.#clock.now();
    const ms = () => this.#clock.now() - t0;
    try {
      const res = await this.#fetchImpl(`${this.#base}${REBOOT_PATH}`, {
        method: 'POST', signal: AbortSignal.timeout(this.#timeoutMs),
      });
      if (!res?.ok) return { ok: false, error: `reboot: HTTP ${res?.status ?? 'error'}`, ms: ms() };
      const body = await res.json().catch(() => null);
      if (body && body.apiSuccess === false) return { ok: false, error: 'reboot: refused', ms: ms() };
    } catch (err) {
      return { ok: false, error: `reboot: ${String(err?.message ?? err)}`, ms: ms() };
    }
    await this.#sleep(this.#downGraceMs);
    while (ms() < this.#readyBudgetMs) {
      if (await this.#answers()) return { ok: true, error: null, ms: ms() };
      await this.#sleep(this.#pollMs);
    }
    return { ok: false, error: 'did not answer after reboot', ms: ms() };
  }

  async #answers() {
    try {
      const res = await this.#fetchImpl(`${this.#base}${READY_PATH}`, { signal: AbortSignal.timeout(this.#timeoutMs) });
      return !!res?.ok;
    } catch {
      return false;
    }
  }
}

export default JamcorderAdapterControl;
