/**
 * HomeAssistantPresenceWitness: IPresenceWitness over the Home Assistant
 * companion app's device tracker for the user (the profile's
 * `identities.homeassistant.device_tracker`). Both are injected; this file
 * imports nothing from Home Assistant code.
 *
 * "Moved" means the tracker's state changed (home, away, a zone) or its
 * position moved more than 100 m since this adapter last read it. Battery and
 * other attribute updates are not movement, so a phone charging at home never
 * looks like it left. Positions are remembered in memory only: after a
 * restart, the first read sets the baseline and only state changes count until
 * the next read.
 *
 * @module location/adapters/HomeAssistantPresenceWitness
 */
import { IPresenceWitness } from '../application/ports/IPresenceWitness.mjs';
import { distanceMeters } from '../domain/geo.mjs';

const MOVE_THRESHOLD_M = 100;

export class HomeAssistantPresenceWitness extends IPresenceWitness {
  #trackerFor; #gateway; #logger;
  /** @type {Map<string, {lat: number, lng: number, movedAt: string|null}>} */
  #positions = new Map();

  /**
   * @param {Object} deps
   * @param {(user: string) => string|null|undefined} deps.trackerFor - the user's tracker entity id
   * @param {() => ({getState: (entityId: string) => Promise<Object|null>}|null)} deps.gateway - resolved per read
   * @param {Object} [deps.logger]
   */
  constructor({ trackerFor, gateway, logger = console }) {
    super();
    if (typeof trackerFor !== 'function' || typeof gateway !== 'function') {
      throw new TypeError('HomeAssistantPresenceWitness requires trackerFor and gateway');
    }
    this.#trackerFor = trackerFor; this.#gateway = gateway; this.#logger = logger;
  }

  async lastMovedAt({ user }) {
    const entityId = this.#trackerFor(user);
    if (typeof entityId !== 'string' || !entityId.startsWith('device_tracker.')) return { kind: 'none' };
    const gateway = this.#gateway();
    if (!gateway?.getState) return { kind: 'unknown' };
    let state;
    try {
      state = await gateway.getState(entityId);
    } catch (error) {
      this.#logger.debug?.('location.witness.read_failed', { user, error: error?.message });
      return { kind: 'unknown' };
    }
    if (!state) return { kind: 'unknown' };

    const changedAt = validIso(state.lastChanged);
    const lat = Number(state.attributes?.latitude);
    const lng = Number(state.attributes?.longitude);
    let positionMovedAt = this.#positions.get(entityId)?.movedAt ?? null;
    if (Number.isFinite(lat) && Number.isFinite(lng)) {
      const previous = this.#positions.get(entityId);
      if (previous && distanceMeters(previous, { lat, lng }) > MOVE_THRESHOLD_M) {
        positionMovedAt = validIso(state.lastUpdated) ?? positionMovedAt;
      }
      if (!previous || positionMovedAt !== previous.movedAt) {
        this.#positions.set(entityId, { lat, lng, movedAt: positionMovedAt });
      }
    }
    const movedAt = [changedAt, positionMovedAt].filter(Boolean).sort().at(-1) ?? null;
    return { kind: 'moved', movedAt };
  }
}

function validIso(value) {
  const ms = Date.parse(value ?? '');
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
}

export default HomeAssistantPresenceWitness;
