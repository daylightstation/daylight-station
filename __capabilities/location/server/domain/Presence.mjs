/**
 * Presence: whether a household user is home, away, or not known.
 * Entity shape only; the rule that moves it lands with presence publishing.
 *
 * @module location/domain/Presence
 */

export const PRESENCE_STATES = Object.freeze(['home', 'away', 'unknown']);

/**
 * @param {{user: string, state: 'home'|'away'|'unknown', since: string|null, lastPointAt?: string|null}} input
 */
export function createPresence({ user, state, since, lastPointAt = null }) {
  if (!PRESENCE_STATES.includes(state)) throw new RangeError(`Unknown presence state: ${state}`);
  return Object.freeze({ user, state, since, lastPointAt });
}
