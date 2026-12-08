/**
 * Feeds the device registry from the WebSocket bus: the Android app sends
 * `push.hello` on connect and every `helloEverySec` seconds (30 in the
 * foreground, 240 in the background), with its device id, owner, inbox token,
 * caps and economy flag. A hello the device auth refuses is dropped; a closed
 * connection is forgotten. Only named fields are logged, never the token.
 */
const MAX_CAPS_KEYS = 16;

/** A plain object of at most 16 short scalar entries, else null. */
function readCaps(caps) {
  if (!caps || typeof caps !== 'object' || Array.isArray(caps)) return null;
  const out = {};
  for (const [key, value] of Object.entries(caps).slice(0, MAX_CAPS_KEYS)) {
    if (typeof key !== 'string' || key.length > 32) continue;
    if (typeof value === 'boolean' || (typeof value === 'number' && Number.isFinite(value))) out[key] = value;
    else if (typeof value === 'string' && value.length <= 32) out[key] = value;
  }
  return out;
}

export function attachAndroidPushBusListener({ eventBus, registry, clock, deviceAuth = null, logger } = {}) {
  const known = new Set();
  let live = true;
  eventBus.onClientMessage((connectionId, message) => {
    if (!live || message?.type !== 'push.hello') return;
    const username = typeof message.username === 'string' ? message.username : '';
    const deviceId = typeof message.deviceId === 'string' ? message.deviceId : '';
    if (!username || !deviceId) return;
    if (!deviceAuth || !deviceAuth.allowHello(connectionId, message)) {
      logger?.warn?.('notification.android.hello-refused', { username, deviceId, connectionId });
      return;
    }
    const helloEverySec = typeof message.helloEverySec === 'number' && Number.isFinite(message.helloEverySec) ? message.helloEverySec : undefined;
    registry.recordHello({
      username, deviceId, connectionId, atMs: clock.now().getTime(),
      helloEverySec, caps: readCaps(message.caps), economy: message.economy === true,
    });
    if (!known.has(connectionId)) {
      known.add(connectionId);
      logger?.info?.('notification.android.connected', { username, deviceId, connectionId, helloEverySec: helloEverySec ?? null });
    } else {
      logger?.debug?.('notification.android.hello', { username, deviceId, connectionId, helloEverySec: helloEverySec ?? null });
    }
  });
  eventBus.onClientDisconnection((connectionId) => {
    if (!live) return;
    if (known.delete(connectionId)) logger?.info?.('notification.android.disconnected', { connectionId });
    registry.forget(connectionId);
  });
  return () => { live = false; };
}
