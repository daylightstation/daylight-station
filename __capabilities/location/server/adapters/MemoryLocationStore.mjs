/**
 * In-memory location store, for tests and for running the module before a
 * real store is set up. Holds points per user; nothing survives a restart.
 *
 * @module location/adapters/MemoryLocationStore
 */
import { ILocationTimelineSource } from '../application/ports/ILocationTimelineSource.mjs';
import { ILocationStore } from '../application/ports/ILocationStore.mjs';

/** The points themselves, shared by the port implementations below. */
export class MemoryLocationData {
  /** @type {Map<string, Array<Object>>} */
  #points = new Map();
  /** @type {Set<string>} users with no account (answer `unconfigured`) */
  unconfigured = new Set();
  /** @type {null|{kind: 'unavailable', reason?: string, retryAfterSeconds?: number}} answer every call with this */
  outage = null;
  /** @type {Map<string, Array<Object>>} stays per user, set by tests */
  stays = new Map();
  /** the account partition the stays come from */
  sourceKey = 'memory';
  /** @type {Map<string, Map<string, Object>>} user -> mirror id -> the store's copy of a place */
  mirrors = new Map();
  /** @type {Array<Object>} every mirror call, for tests */
  mirrorCalls = [];
  #nextMirrorId = 1;

  /** Apply a mirror request the way a store would; answers placeId → mirror id. */
  mirror(user, places, retiredIds) {
    const copies = this.mirrors.get(user) ?? new Map();
    for (const id of retiredIds) copies.delete(String(id));
    const mirrorIds = {};
    for (const place of places) {
      let id = place.mirrorId != null && copies.has(String(place.mirrorId)) ? String(place.mirrorId) : null;
      if (!id) { id = String(this.#nextMirrorId); this.#nextMirrorId += 1; }
      copies.set(id, { name: place.name, lat: place.lat, lng: place.lng, radiusM: place.radiusM });
      mirrorIds[place.placeId] = id;
    }
    this.mirrors.set(user, copies);
    return mirrorIds;
  }

  pointsFor(user) { return this.#points.get(user) ?? []; }

  add(user, points) {
    const list = this.#points.get(user) ?? [];
    const ids = new Set(list.map((point) => point.id));
    let saved = 0;
    let duplicate = 0;
    for (const point of points) {
      if (ids.has(point.id)) { duplicate += 1; continue; }
      ids.add(point.id);
      list.push(point);
      saved += 1;
    }
    this.#points.set(user, list);
    return { saved, duplicate };
  }

  /** The answer for a call about `user` that cannot reach its points, or null. */
  refusal(user) {
    if (this.outage) return this.outage;
    if (this.unconfigured.has(user)) return { kind: 'unconfigured' };
    return null;
  }
}

export class MemoryLocationStore extends ILocationStore {
  #data;
  /** @type {Array<Object>} every ingest call, for tests */
  calls = [];

  /** @param {{data: MemoryLocationData}} deps */
  constructor({ data }) {
    super();
    this.#data = data;
  }

  async ingest({ user, sourceId, points }) {
    this.calls.push({ user, sourceId, points: points.length });
    const refused = this.#data.refusal(user);
    if (refused) return refused;
    const { saved, duplicate } = this.#data.add(user, points.map((point) => ({ ...point, sourceId })));
    return { kind: 'ok', saved, duplicate, filtered: 0 };
  }
}

export class MemoryTimelineSource extends ILocationTimelineSource {
  #data;

  /** @param {{data: MemoryLocationData}} deps */
  constructor({ data }) {
    super();
    this.#data = data;
  }

  async lastPointAt({ user, since }) {
    const refused = this.#data.refusal(user);
    if (refused) return refused;
    const at = this.#data.pointsFor(user)
      .map((point) => point.at)
      .filter((value) => value >= since)
      .sort()
      .at(-1) ?? null;
    return { kind: 'ok', at };
  }

  async stays({ user }) {
    const refused = this.#data.refusal(user);
    if (refused) return refused.kind === 'unconfigured' ? refused : { kind: 'unavailable' };
    return { kind: 'ok', sourceKey: this.#data.sourceKey, stays: [...(this.#data.stays.get(user) ?? [])] };
  }

  async trail({ user, from, to }) {
    const refused = this.#data.refusal(user);
    if (refused) return refused.kind === 'unconfigured' ? refused : { kind: 'unavailable' };
    const points = this.#data.pointsFor(user)
      .filter((point) => point.at >= from && point.at < to)
      .sort((a, b) => a.at.localeCompare(b.at))
      .map(({ at, lat, lng }) => ({ at, lat, lng }));
    return { kind: 'ok', segments: points.length ? [points] : [] };
  }

  async mirrorNamedPlaces({ user, places, retiredIds = [] }) {
    this.#data.mirrorCalls.push({ user, places: places.map((place) => place.placeId), retiredIds: [...retiredIds] });
    const refused = this.#data.refusal(user);
    if (refused) return refused;
    return { kind: 'ok', mirrorIds: this.#data.mirror(user, places, retiredIds) };
  }
}

/** Build the memory store adapters over one shared data set. */
export function createMemoryLocationStore() {
  const data = new MemoryLocationData();
  return { data, store: new MemoryLocationStore({ data }), timeline: new MemoryTimelineSource({ data }) };
}
