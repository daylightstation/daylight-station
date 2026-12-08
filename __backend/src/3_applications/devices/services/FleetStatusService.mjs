/**
 * The household's own hardware and services that are neither a screen nor a
 * speaker (the server, the playback hub, the ESP relays, the garage sensor
 * bridge), each with whether it is up and when it was last heard from. Read by
 * the phone's Devices tab (Other) through GET /api/v1/fleet/status.
 *
 * A member is `{ id, name, kind, read }`; `read()` answers
 * `{ state, lastSeenAt?, detail? }`, where state is:
 *   - 'online'  heard from within its freshness window (or it is this server)
 *   - 'quiet'   heard from since the server started, but not lately. For a board
 *               that sends no keepalive (OBD, OMR, barcode) this is the normal
 *               resting state, not a fault: `keepalive: false` says so.
 *   - 'offline' a member with a keepalive that has gone past its window
 *   - 'unknown' nothing heard since the server started (last-seen is kept in
 *               memory, so a deploy forgets it)
 * A member whose read throws is reported 'unknown' with the error as its detail:
 * one broken source never hides the rest.
 */
export class FleetStatusService {
  #members;
  #clock;
  #startedAt;

  constructor({ members = [], clock = Date } = {}) {
    this.#members = members;
    this.#clock = clock;
    this.#startedAt = clock.now();
  }

  status() {
    const now = this.#clock.now();
    const members = this.#members.map((m) => {
      let read;
      try {
        read = m.read(now) || { state: 'unknown' };
      } catch (err) {
        read = { state: 'unknown', detail: `Could not read: ${err.message}` };
      }
      return {
        id: m.id,
        name: m.name,
        kind: m.kind,
        state: read.state,
        lastSeenAt: read.lastSeenAt ? new Date(read.lastSeenAt).toISOString() : null,
        detail: read.detail || '',
        keepalive: m.keepalive !== false,
      };
    });
    return { at: new Date(now).toISOString(), watchingSince: new Date(this.#startedAt).toISOString(), members };
  }
}

/**
 * Last frame per firmware source, from the relays' event-bus frames. `gateway`
 * is the RelayWatchdogFirmwareGateway (any frame from a listed source counts;
 * a `hello` also carries the board's boot count and uptime).
 */
export function createFirmwareLastSeen({ gateway, sources, clock = Date }) {
  const seen = new Map();
  gateway.subscribe(Object.fromEntries(sources.map((s) => [s, {}])), (signal) => {
    const prev = seen.get(signal.relayId) || {};
    seen.set(signal.relayId, {
      lastSeenAt: clock.now(),
      bootCount: Number.isFinite(signal.bootCount) ? signal.bootCount : prev.bootCount,
      uptimeS: Number.isFinite(signal.uptimeS) ? signal.uptimeS : prev.uptimeS,
    });
  });
  return { get: (source) => seen.get(source) || null };
}

/** A firmware member's read: online within `freshMs`, else quiet or offline by whether it keeps alive. */
export function firmwareRead({ lastSeen, sources, freshMs = null }) {
  return (now) => {
    let newest = null;
    for (const s of sources) {
      const e = lastSeen.get(s);
      if (e && (!newest || e.lastSeenAt > newest.lastSeenAt)) newest = e;
    }
    if (!newest) return { state: 'unknown' };
    const fresh = freshMs !== null && now - newest.lastSeenAt <= freshMs;
    const detail = Number.isFinite(newest.uptimeS) ? `Board up ${duration(newest.uptimeS * 1000)}` : '';
    if (fresh) return { state: 'online', lastSeenAt: newest.lastSeenAt, detail };
    return { state: freshMs === null ? 'quiet' : 'offline', lastSeenAt: newest.lastSeenAt, detail };
  };
}

export function duration(ms) {
  const m = Math.floor(ms / 60_000);
  if (m < 60) return `${Math.max(1, m)} min`;
  const h = Math.floor(m / 60);
  if (h < 48) return `${h} h`;
  return `${Math.floor(h / 24)} d`;
}
