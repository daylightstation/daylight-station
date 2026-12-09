/**
 * HomeAssistantVolumeAdapter - hardware audio level for a screen whose
 * speaker Home Assistant reaches as a `media_player` entity (an LG webOS TV).
 *
 * A step uses HA's own `media_player.volume_up` / `volume_down`: the TV moves
 * one of its own notches, so nothing has to read the level first. A level
 * (0..100) is `media_player.volume_set` with `volume_level` = level / 100.
 *
 * The entity is `unavailable` while the TV is off. Nothing here powers it on:
 * an off TV answers `{ ok: false, reason }` and no service is called.
 *
 * @module adapters/devices
 */
import { IVolumeControl } from '#apps/devices/ports/IVolumeControl.mjs';

/** Entity states in which the TV cannot take a volume command. */
const NOT_LISTENING = new Map([
  ['unavailable', 'unavailable'],
  ['unknown', 'unavailable'],
  ['off', 'off'],
  ['standby', 'off'],
]);

export class HomeAssistantVolumeAdapter extends IVolumeControl {
  #gateway;
  #entity;
  #logger;

  /**
   * @param {{entity: string}} config - a `media_player.*` entity id
   * @param {{gateway: Object, logger?: Object}} deps - gateway: IHomeAutomationGateway
   */
  constructor(config = {}, deps = {}) {
    super();
    if (!deps.gateway) throw new Error('HomeAssistantVolumeAdapter requires gateway');
    if (typeof config.entity !== 'string' || !config.entity.startsWith('media_player.')) {
      throw new Error(`HomeAssistantVolumeAdapter requires a media_player entity (got ${String(config.entity)})`);
    }
    this.#gateway = deps.gateway;
    this.#entity = config.entity;
    this.#logger = deps.logger || console;
  }

  hasVolumeControl() {
    return true;
  }

  get entity() {
    return this.#entity;
  }

  /**
   * @param {number} level - 0..100
   * @returns {Promise<import('#apps/devices/ports/IVolumeControl.mjs').VolumeControlResult>}
   */
  async setVolume(level) {
    if (!Number.isInteger(level) || level < 0 || level > 100) {
      return { ok: false, error: `Volume level must be an integer 0..100 (got ${String(level)})` };
    }
    const offline = await this.#offline();
    if (offline) return offline;

    const result = await this.#gateway.callService('media_player', 'volume_set', {
      entity_id: this.#entity, volume_level: level / 100,
    });
    if (!result?.ok) return this.#failed('set', { level }, result);
    this.#logger.info?.('device.ha.volume.set', { entity: this.#entity, level });
    return { ok: true, level };
  }

  /**
   * One of the TV's own notches up (1) or down (-1).
   * @param {1|-1} direction
   * @returns {Promise<import('#apps/devices/ports/IVolumeControl.mjs').VolumeControlResult>}
   */
  async stepVolume(direction) {
    if (direction !== 1 && direction !== -1) {
      return { ok: false, error: `Volume step must be 1 or -1 (got ${String(direction)})` };
    }
    const offline = await this.#offline();
    if (offline) return offline;

    const service = direction === 1 ? 'volume_up' : 'volume_down';
    const result = await this.#gateway.callService('media_player', service, { entity_id: this.#entity });
    if (!result?.ok) return this.#failed('step', { direction }, result);
    this.#logger.info?.('device.ha.volume.step', { entity: this.#entity, direction });
    return { ok: true, stepped: direction };
  }

  /**
   * The level the entity reports (`volume_level`, 0..1), as 0..100.
   * @returns {Promise<import('#apps/devices/ports/IVolumeControl.mjs').VolumeControlResult>}
   */
  async getVolume() {
    const state = await this.#gateway.getState(this.#entity);
    const offline = offlineResult(this.#entity, state);
    if (offline) return offline;
    const raw = Number(state.attributes?.volume_level);
    if (state.attributes?.volume_level == null || !Number.isFinite(raw)) {
      return { ok: false, error: `${this.#entity} did not report a volume level` };
    }
    return { ok: true, level: Math.round(raw * 100) };
  }

  /** `{ ok:false, reason }` when the TV cannot take a command, else null. */
  async #offline() {
    const state = await this.#gateway.getState(this.#entity);
    const offline = offlineResult(this.#entity, state);
    if (offline) this.#logger.info?.('device.ha.volume.offline', { entity: this.#entity, reason: offline.reason });
    return offline;
  }

  #failed(action, fields, result) {
    this.#logger.warn?.(`device.ha.volume.${action}.failed`, { entity: this.#entity, ...fields, error: result?.error ?? null });
    return { ok: false, error: result?.error || `Home Assistant rejected the volume ${action}` };
  }
}

function offlineResult(entity, state) {
  const reason = state ? NOT_LISTENING.get(state.state) : 'unavailable';
  if (!reason) return null;
  return {
    ok: false,
    reason,
    error: reason === 'off'
      ? `${entity} is off; turn the TV on to change its volume`
      : `${entity} is unavailable (the TV is probably off); turn it on to change its volume`,
  };
}

export default HomeAssistantVolumeAdapter;
