/**
 * Stop a screen's player unless it is known to be showing something other
 * than `contentId` (the household put something else on since). An unknown
 * state (no snapshot) is stopped: the phone's audio must not keep playing
 * in a room nobody routed it to. Never throws.
 *
 * @returns {Promise<boolean>} true when a stop was sent and landed
 */
export async function stopIfShowing(screens, screen, contentId, logger, sourceId) {
  let showing = null;
  try { showing = screens.showing(screen) ?? null; } catch { showing = null; }
  if (showing && showing !== contentId) {
    logger.info?.('intake.screen.left_alone', { sourceId, screen, showing });
    return false;
  }
  try {
    const result = await screens.stop(screen);
    if (result && result.ok === false) {
      logger.warn?.('intake.screen.stop_failed', { sourceId, screen, error: result.error ?? null });
      return false;
    }
    return true;
  } catch (err) {
    logger.warn?.('intake.screen.stop_failed', { sourceId, screen, error: err?.message });
    return false;
  }
}

export default stopIfShowing;

/**
 * The screen a source's audio is on: the one it was routed to, or — when
 * nothing was routed this run (present at boot, or loaded by hand) — its
 * default screen, but only when that screen reports showing it.
 *
 * @returns {{ screen: string|null, known: boolean }} known: true when routed
 */
export function locateScreen({ routes, screens, getConfig, sourceId, routeFor }) {
  const routed = routes.screenOf(sourceId);
  if (routed) return { screen: routed, known: true };
  let config = null;
  try { config = getConfig?.() ?? null; } catch { config = null; }
  const { screen } = routeFor(config, sourceId);
  if (!screen) return { screen: null, known: false };
  let showing = null;
  try { showing = screens.showing(screen) ?? null; } catch { showing = null; }
  return showing === `intake:${sourceId}` ? { screen, known: false } : { screen: null, known: false };
}
