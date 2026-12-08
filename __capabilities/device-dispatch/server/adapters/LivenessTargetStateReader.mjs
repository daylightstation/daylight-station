/**
 * ITargetStateReader over the device liveness cache (DeviceLivenessService): the
 * last session snapshot each device reported, and whether it still reports.
 *
 * Layer: ADAPTER. Composition hands it the liveness service; it reads only
 * `getLastSnapshot(deviceId)` and `isOnline(deviceId)`.
 *
 * @module device-dispatch/adapters/LivenessTargetStateReader
 */
const PLAYING = new Set(['playing', 'loading', 'buffering', 'stalled']);

export class LivenessTargetStateReader {
  #liveness;

  /** @param {{liveness: {getLastSnapshot: Function, isOnline: Function}}} deps */
  constructor({ liveness } = {}) {
    if (typeof liveness?.getLastSnapshot !== 'function' || typeof liveness?.isOnline !== 'function') {
      throw new TypeError('LivenessTargetStateReader requires a liveness service');
    }
    this.#liveness = liveness;
  }

  /** @returns {'playing'|'idle'|'off'|null} */
  stateOf(deviceId) {
    const last = this.#liveness.getLastSnapshot(deviceId);
    if (!last) return null;
    if (!this.#liveness.isOnline(deviceId)) return 'off';
    return PLAYING.has(last.snapshot?.state) ? 'playing' : 'idle';
  }
}

export default LivenessTargetStateReader;
