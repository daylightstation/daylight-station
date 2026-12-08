/**
 * What a binding's `when.target_state` reads: the state of a target device as the
 * house last saw it.
 *
 *   stateOf(deviceId) -> 'playing' | 'idle' | 'off' | null
 *
 * off: not reporting. playing: playing, loading or buffering. idle: anything else.
 * null: nothing is known about the device, and a target_state condition then fails.
 * Synchronous: it reads what is already cached, never the device.
 */
export function assertTargetStateReader(reader) {
  if (typeof reader?.stateOf !== 'function') throw new Error('Target state reader requires stateOf()');
  return reader;
}
