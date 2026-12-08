/**
 * ManagePlaces: the household's named places (home, schools, the gym), and
 * keeping the location store's copies in line with them.
 *
 * The household list is the source of truth. Every edit marks the users it
 * touches as needing a mirror; a user's mirror runs 60 s after the last edit,
 * and at most once per 10 minutes, because each change in the store makes it
 * rebuild that user's timeline. A burst of edits costs one rebuild.
 *
 * @module location/application/usecases/ManagePlaces
 */
import {
  HOME_PLACE_ID, createPlace, placeAppliesTo, placeIdFromName, uniquePlaceId, validatePlaceFields,
} from '../../domain/Place.mjs';

export const MIRROR_SETTLE_MS = 60 * 1000;
export const MIRROR_MIN_INTERVAL_MS = 10 * 60 * 1000;

export class ManagePlaces {
  #places; #timeline; #scheduler; #clock; #listUsers; #logger;
  /** @type {Map<string, {cancel: (() => void)|null, lastRunAt: number|null, running: boolean, again: boolean}>} */
  #mirrors = new Map();

  /**
   * @param {Object} deps
   * @param {import('../ports/IPlaceRepository.mjs').IPlaceRepository} deps.places
   * @param {import('../ports/ILocationTimelineSource.mjs').ILocationTimelineSource} deps.timeline - the store mirror
   * @param {import('../ports/IScheduler.mjs').IScheduler} deps.scheduler
   * @param {import('../ports/IClock.mjs').IClock} deps.clock
   * @param {() => string[]} deps.listUsers - household usernames (a place with no user list applies to all)
   * @param {Object} [deps.logger]
   */
  constructor({ places, timeline, scheduler, clock, listUsers, logger = console }) {
    if (!places || !timeline || !scheduler || !clock || typeof listUsers !== 'function') {
      throw new TypeError('ManagePlaces requires places, timeline, scheduler, clock and listUsers');
    }
    this.#places = places; this.#timeline = timeline; this.#scheduler = scheduler; this.#clock = clock;
    this.#listUsers = listUsers; this.#logger = logger;
  }

  /**
   * The place list. With `forUser`, only the places that apply to that user and
   * have a geofence (what a phone watches).
   * @returns {{places: Object[], revision: number}}
   */
  list({ forUser = null } = {}) {
    const { places, revision } = this.#places.load();
    const visible = forUser ? places.filter((place) => place.geofence && placeAppliesTo(place, forUser)) : places;
    return { places: visible.map(publicPlace), revision };
  }

  /**
   * @param {Object} input - {name, kind, lat, lng, radiusM?, geofence?, users?, id?}
   * @returns {{kind: 'created', place: Object} | {kind: 'invalid', field: string, reason: string} | {kind: 'conflict', reason: string}}
   */
  create(input) {
    const checked = validatePlaceFields(input);
    if (!checked.ok) return { kind: 'invalid', field: checked.field, reason: checked.reason };
    const document = this.#places.load();
    const taken = new Set(document.places.map((place) => place.id));
    const wanted = input?.id === HOME_PLACE_ID || checked.fields.kind === 'home' ? HOME_PLACE_ID : placeIdFromName(checked.fields.name);
    if (wanted === HOME_PLACE_ID && taken.has(HOME_PLACE_ID)) return { kind: 'conflict', reason: 'home_exists' };
    const id = wanted ? uniquePlaceId(wanted, taken) : null;
    if (!id) return { kind: 'invalid', field: 'name', reason: 'invalid_name' };
    const place = createPlace({ id, ...checked.fields, updatedAt: this.#nowIso(), version: 1, mirror: {} });
    this.#places.save({ ...document, revision: document.revision + 1, places: [...document.places, place] });
    this.#markDirty(this.#usersOf(place));
    return { kind: 'created', place: publicPlace(place) };
  }

  /**
   * @returns {{kind: 'updated', place: Object} | {kind: 'not_found'} | {kind: 'invalid', field: string, reason: string}}
   */
  update(id, patch) {
    const checked = validatePlaceFields(patch, { partial: true });
    if (!checked.ok) return { kind: 'invalid', field: checked.field, reason: checked.reason };
    const document = this.#places.load();
    const current = document.places.find((place) => place.id === id);
    if (!current) return { kind: 'not_found' };
    if (id === HOME_PLACE_ID && checked.fields.kind && checked.fields.kind !== 'home') {
      return { kind: 'invalid', field: 'kind', reason: 'home_kind_fixed' };
    }
    const next = createPlace({
      ...current, ...checked.fields, updatedAt: this.#nowIso(), version: current.version + 1, mirror: current.mirror,
    });
    const before = new Set(this.#usersOf(current));
    const after = new Set(this.#usersOf(next));
    const retired = { ...document.retired };
    const mirror = { ...next.mirror };
    for (const user of before) {
      if (after.has(user) || mirror[user] == null) continue;
      retired[user] = [...(retired[user] ?? []), String(mirror[user])];
      delete mirror[user];
    }
    const saved = createPlace({ ...next, mirror });
    this.#places.save({
      revision: document.revision + 1,
      places: document.places.map((place) => (place.id === id ? saved : place)),
      retired,
    });
    this.#markDirty([...new Set([...before, ...after])]);
    return { kind: 'updated', place: publicPlace(saved) };
  }

  /** @returns {{kind: 'removed'} | {kind: 'not_found'} | {kind: 'protected'}} */
  remove(id) {
    if (id === HOME_PLACE_ID) return { kind: 'protected' };
    const document = this.#places.load();
    const current = document.places.find((place) => place.id === id);
    if (!current) return { kind: 'not_found' };
    const retired = { ...document.retired };
    for (const [user, mirrorId] of Object.entries(current.mirror ?? {})) {
      if (mirrorId != null) retired[user] = [...(retired[user] ?? []), String(mirrorId)];
    }
    this.#places.save({
      revision: document.revision + 1,
      places: document.places.filter((place) => place.id !== id),
      retired,
    });
    this.#markDirty([...new Set([...this.#usersOf(current), ...Object.keys(current.mirror ?? {})])]);
    return { kind: 'removed' };
  }

  /**
   * Mirror one user's places to the store now. Normally called by the throttle.
   * @returns {Promise<'mirrored'|'unconfigured'|'unavailable'|'failed'>}
   */
  async mirrorUser(user) {
    let document;
    try {
      document = this.#places.load();
    } catch (error) {
      this.#logger.warn?.('location.places.unreadable', { error: error?.message });
      return 'failed';
    }
    const mine = document.places.filter((place) => placeAppliesTo(place, user));
    const retiredIds = [...(document.retired[user] ?? [])];
    const answer = await this.#timeline.mirrorNamedPlaces({
      user,
      places: mine.map((place) => ({
        placeId: place.id, name: place.name, lat: place.lat, lng: place.lng, radiusM: place.radiusM,
        mirrorId: place.mirror?.[user] ?? null,
      })),
      retiredIds,
    });
    if (answer.kind === 'unconfigured') return 'unconfigured';
    if (answer.kind !== 'ok') {
      this.#logger.warn?.('location.places.mirror_failed', { user, kind: answer.kind, reason: answer.reason ?? null });
      return 'unavailable';
    }
    // Re-read: an edit may have landed while the store was answering.
    const latest = this.#places.load();
    const done = new Set(retiredIds);
    const retired = { ...latest.retired };
    const left = (latest.retired[user] ?? []).filter((id) => !done.has(id));
    if (left.length) retired[user] = left; else delete retired[user];
    const places = latest.places.map((place) => {
      const mirrorId = answer.mirrorIds[place.id];
      if (mirrorId == null || place.mirror?.[user] === mirrorId) return place;
      return createPlace({ ...place, mirror: { ...place.mirror, [user]: mirrorId } });
    });
    this.#places.save({ revision: latest.revision, places, retired });
    this.#logger.info?.('location.places.mirrored', { user, places: mine.length, retired: retiredIds.length });
    return 'mirrored';
  }

  /** Cancel pending mirrors (shutdown). */
  stop() {
    for (const state of this.#mirrors.values()) state.cancel?.();
    this.#mirrors.clear();
  }

  #markDirty(users) {
    const now = this.#clock.now();
    for (const user of users) {
      const state = this.#mirrors.get(user) ?? { cancel: null, lastRunAt: null, running: false, again: false };
      this.#mirrors.set(user, state);
      if (state.running) { state.again = true; continue; }
      state.cancel?.();
      const earliest = state.lastRunAt == null ? now : state.lastRunAt + MIRROR_MIN_INTERVAL_MS;
      const delay = Math.max(MIRROR_SETTLE_MS, earliest - now);
      state.cancel = this.#scheduler.after(delay, () => { void this.#runMirror(user); });
    }
  }

  async #runMirror(user) {
    const state = this.#mirrors.get(user);
    if (!state) return;
    state.cancel = null;
    state.running = true;
    state.lastRunAt = this.#clock.now();
    let outcome = 'failed';
    try {
      outcome = await this.mirrorUser(user);
    } catch (error) {
      this.#logger.warn?.('location.places.mirror_failed', { user, error: error?.message });
    } finally {
      state.running = false;
    }
    if (state.again || outcome === 'unavailable' || outcome === 'failed') {
      state.again = false;
      this.#markDirty([user]);
    }
  }

  #usersOf(place) {
    if (Array.isArray(place.users)) return place.users;
    try {
      return [...new Set(this.#listUsers() ?? [])];
    } catch {
      return [];
    }
  }

  #nowIso() { return new Date(this.#clock.now()).toISOString(); }
}

/** A place as callers see it: without the store's copy ids. */
function publicPlace({ mirror, ...place }) {
  return { ...place };
}

export default ManagePlaces;
