/**
 * Released stream sessions (spec S4): the stream sessions a player has left, kept for a
 * short retention so a late fetch for one is answered "gone" (410) at once instead of
 * reaching the provider.
 *
 * record(streamSessionId, { providerKeys?, at? }) -> void
 *   The session and every key the provider names it by (the keys the proxy will see).
 * isReleased(key) -> boolean
 *   Whether a stream session id or provider key was released within the retention.
 */
export class IReleasedStreamSessions {
  record(_streamSessionId, _options) { throw new Error('IReleasedStreamSessions.record not implemented'); }
  isReleased(_key) { throw new Error('IReleasedStreamSessions.isReleased not implemented'); }
}

export default IReleasedStreamSessions;
