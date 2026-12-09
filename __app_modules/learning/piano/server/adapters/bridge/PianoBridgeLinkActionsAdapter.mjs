const DEFAULT_TIMEOUT_MS = 10_000;
/** After the radio comes back, Android needs a moment before a MIDI connect can work. */
const RADIO_ON_SETTLE_MS = 8_000;
/** The loopback probe waits 1.5 s for the echo on the tablet. */
const LOOPBACK_TIMEOUT_MS = 20_000;

const realSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * The tablet app's MIDI-link endpoints (its control API), used by the supervisor's
 * link recovery: cycle the tablet's Bluetooth radio and reconnect MIDI, probe the
 * echo, and read whether someone is playing. Never throws: every outcome is a value.
 *
 * The cycle is the one that cured a one-way link by hand on 2026-12-09:
 * POST /bluetooth/power off, wait, on, wait, POST /connect.
 */
export class PianoBridgeLinkActionsAdapter {
  #baseUrl; #fetchImpl; #timeoutMs; #headers; #sleep;

  constructor({ bridgeUrl, fetchImpl = globalThis.fetch, timeoutMs = DEFAULT_TIMEOUT_MS, headers = {}, sleep = realSleep } = {}) {
    if (!bridgeUrl) throw new Error('PianoBridgeLinkActionsAdapter requires bridgeUrl');
    this.#baseUrl = bridgeUrl.replace(/^ws(s?):\/\//i, 'http$1://').replace(/\/+$/, '');
    this.#fetchImpl = fetchImpl;
    this.#timeoutMs = timeoutMs;
    this.#headers = { ...headers };
    this.#sleep = sleep;
  }

  /** @returns {Promise<{ok:boolean, error:string|null}>} */
  async linkCycle(settleMs) {
    const off = await this.#post('/bluetooth/power', { enabled: false });
    if (!off.ok) return { ok: false, error: `radio off: ${off.error}` };
    await this.#sleep(Math.max(0, Number(settleMs) || 0));
    // Once the radio is off it must come back on, whatever else fails.
    let on = await this.#post('/bluetooth/power', { enabled: true });
    if (!on.ok) { await this.#sleep(2_000); on = await this.#post('/bluetooth/power', { enabled: true }); }
    if (!on.ok) return { ok: false, error: `radio on: ${on.error}` };
    await this.#sleep(RADIO_ON_SETTLE_MS);
    const connect = await this.#post('/connect');
    return connect.ok ? { ok: true, error: null } : { ok: false, error: `connect: ${connect.error}` };
  }

  /** A fresh echo probe. @returns {Promise<{echoed:boolean|null, rttMs:number|null, error:string|null}>} */
  async probeEcho() {
    const r = await this.#post('/loopback', undefined, LOOPBACK_TIMEOUT_MS);
    if (!r.ok) return { echoed: null, rttMs: null, error: r.error };
    const echoed = r.body?.echoed;
    return { echoed: typeof echoed === 'boolean' ? echoed : null, rttMs: r.body?.rttMs ?? null, error: null };
  }

  /**
   * Is the piano in use? Keys reached the bridge since the doctor's last check, or the
   * app is playing a take. Unknown reads as busy: a disruptive rung must not guess.
   * @returns {Promise<{busy:boolean, known:boolean, doctorFixing:boolean}>}
   */
  async activity() {
    try {
      const [doctor, status] = await Promise.all([this.#get('/doctor'), this.#get('/status')]);
      const bytes = doctor?.check?.bytesInSinceLast;
      const playing = status?.seq?.playing === true || status?.seq?.state === 'playing';
      // The tablet's own doctor may be mid-ladder; two radio bounces at once fight.
      const doctorFixing = doctor?.fixing != null;
      if (typeof bytes !== 'number') return { busy: true, known: false, doctorFixing };
      return { busy: bytes > 0 || playing, known: true, doctorFixing };
    } catch {
      return { busy: true, known: false, doctorFixing: false };
    }
  }

  async #get(path) {
    const res = await this.#fetchImpl(`${this.#baseUrl}${path}`, {
      method: 'GET', headers: this.#headers, signal: AbortSignal.timeout(this.#timeoutMs),
    });
    if (!res?.ok) throw new Error(`HTTP ${res?.status ?? 'error'} from ${path}`);
    return res.json();
  }

  async #post(path, body, timeoutMs = this.#timeoutMs) {
    try {
      const res = await this.#fetchImpl(`${this.#baseUrl}${path}`, {
        method: 'POST',
        headers: body === undefined ? this.#headers : { ...this.#headers, 'content-type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (res?.status === 404) return { ok: false, error: 'endpoint-missing' };
      if (!res?.ok) return { ok: false, error: `HTTP ${res?.status ?? 'error'}` };
      const parsed = await res.json().catch(() => ({}));
      if (parsed?.ok === false) return { ok: false, error: String(parsed.error ?? 'refused'), body: parsed };
      return { ok: true, error: null, body: parsed };
    } catch (err) {
      return { ok: false, error: String(err?.message ?? err) };
    }
  }
}

export default PianoBridgeLinkActionsAdapter;
