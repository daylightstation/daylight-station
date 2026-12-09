/**
 * RouteNewIntakeSession - when a phone starts playing to the hub, play its
 * audio (`intake:<id>`) on the phone's default screen.
 *
 * Fed every `intake:session` event the observer publishes (handle()):
 *   - started | changed | progressed with transport 'playing': route once.
 *     A session that starts paused routes on its first 'playing'.
 *   - ended: forget the source, so its next session routes again.
 *
 * Guards:
 *   - Once per session: after the first attempt (loaded, skipped or failed)
 *     the session is settled until it ends. A hand Move/Stop settles it too.
 *   - Present at boot: a session seen before the observer's first successful
 *     read (`isArmed()` false) was already playing before this backend
 *     started. It is never auto-routed, so a deploy does not take over a
 *     screen.
 *   - Policy (`getConfig()` → media/intake.yml, see intakeRouting.mjs): no
 *     file, no entry, `auto_route: false`, or an unknown screen → skipped.
 *
 * Never throws: a failed load logs `intake.route.failed` (warn).
 *
 * Logs: intake.route.loaded { sourceId, screen }
 *       intake.route.skipped { sourceId, reason[, screen] }
 *       intake.route.failed  { sourceId, screen, error }
 */

import { routeFor } from '../intakeRouting.mjs';

export class RouteNewIntakeSession {
  #screens;
  #routes;
  #getConfig;
  #isArmed;
  #logger;

  /**
   * @param {{
   *   screens: import('../ports/IIntakeScreenLoader.mjs').IIntakeScreenLoader,
   *   routes: import('../IntakeRouteTable.mjs').IntakeRouteTable,
   *   getConfig?: () => unknown,
   *   isArmed?: () => boolean,
   *   logger?: object
   * }} deps
   */
  constructor({ screens, routes, getConfig = () => null, isArmed = () => true, logger } = {}) {
    if (!screens) throw new Error('RouteNewIntakeSession: screens required');
    if (!routes) throw new Error('RouteNewIntakeSession: routes required');
    this.#screens = screens;
    this.#routes = routes;
    this.#getConfig = getConfig;
    this.#isArmed = isArmed;
    this.#logger = logger || console;
  }

  /**
   * @param {{ type: string, data: object }} event an `intake:session` event
   * @returns {Promise<'loaded'|'skipped'|'failed'|null>} what was done (null: nothing)
   */
  async handle(event) {
    try {
      return await this.#handle(event);
    } catch (err) {
      this.#logger.warn?.('intake.route.failed', {
        sourceId: event?.data?.sourceId ?? null, error: err?.message,
      });
      return 'failed';
    }
  }

  async #handle(event) {
    const sourceId = event?.data?.sourceId;
    if (typeof sourceId !== 'string' || sourceId.length === 0) return null;

    if (event.type === 'intake.session.ended') {
      this.#routes.forget(sourceId);
      return null;
    }
    if (this.#routes.isSettled(sourceId)) return null;

    if (!this.#isArmed()) {
      this.#routes.markAtBoot(sourceId);
      this.#logger.info?.('intake.route.skipped', { sourceId, reason: 'present-at-boot' });
      return 'skipped';
    }
    if (event.data.transport !== 'playing') return null;

    this.#routes.settle(sourceId);
    let config = null;
    try { config = this.#getConfig(); } catch { config = null; }
    const { screen, reason } = routeFor(config, sourceId);
    if (!screen) {
      this.#logger.info?.('intake.route.skipped', { sourceId, reason });
      return 'skipped';
    }
    if (!this.#screens.hasScreen(screen)) {
      this.#logger.warn?.('intake.route.skipped', { sourceId, screen, reason: 'unknown-screen' });
      return 'skipped';
    }

    let result;
    try {
      result = await this.#screens.load(screen, `intake:${sourceId}`);
    } catch (err) {
      result = { ok: false, error: err?.message };
    }
    if (result?.ok !== true) {
      this.#logger.warn?.('intake.route.failed', { sourceId, screen, error: result?.error ?? 'load failed' });
      return 'failed';
    }
    this.#routes.setScreen(sourceId, screen);
    this.#logger.info?.('intake.route.loaded', { sourceId, screen });
    return 'loaded';
  }
}

export default RouteNewIntakeSession;
