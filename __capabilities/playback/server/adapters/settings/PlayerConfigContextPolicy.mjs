/**
 * Household playback-context policy, read from player/config.yml → playback_context.
 * YAML is snake_case; everything this returns is camelCase and already validated by the
 * domain vocabulary. A bad config value is dropped and logged, never thrown into a play.
 */
import { IPlaybackContextPolicy } from '../../application/ports/IPlaybackContextPolicy.mjs';
import {
  CONTENT_CLASS, DEFAULT_INTENT, contentClassOf, playbackRateOf, qualityOf, autoAdjustOf,
} from '../../domain/settings/vocabulary.mjs';

const MUSIC_KINDS = new Set(['track', 'album', 'artist', 'song']);
const SETTINGS = [
  { snake: 'playback_rate', camel: 'playbackRate', parse: playbackRateOf },
  { snake: 'quality', camel: 'quality', parse: qualityOf },
  { snake: 'auto_adjust', camel: 'autoAdjust', parse: autoAdjustOf },
];

export class PlayerConfigContextPolicy extends IPlaybackContextPolicy {
  #configService;
  #logger;

  /**
   * @param {object} deps
   * @param {object} deps.configService - getHouseholdAppConfig(householdId, appName)
   * @param {object} [deps.logger] - receives `playback.settings.config_invalid` warnings
   */
  constructor({ configService, logger = null } = {}) {
    super();
    this.#configService = configService;
    this.#logger = logger;
  }

  // Read per call so /system/reload and admin edits apply without a restart.
  #block() {
    return this.#configService?.getHouseholdAppConfig?.(null, 'player')?.playback_context ?? {};
  }

  #invalid(where, field, value, reason) {
    this.#logger?.warn?.('playback.settings.config_invalid', { where, field, value, reason });
  }

  #settingsOf(raw, where) {
    const out = {};
    if (!raw || typeof raw !== 'object') return out;
    for (const { snake, camel, parse } of SETTINGS) {
      if (raw[snake] == null) continue;
      try {
        out[camel] = parse(raw[snake]);
      } catch (error) {
        this.#invalid(where, camel, raw[snake], error?.message);
      }
    }
    return out;
  }

  #classOf(label, where) {
    if (label == null) return null;
    const known = contentClassOf(label);
    if (!known) this.#invalid(where, 'contentClass', label, 'not a known content class');
    return known;
  }

  #ceilingOf(value, where) {
    if (value == null) return null;
    try {
      const id = qualityOf(value);
      // `auto` is not a rung; as a ceiling it would raise quality to "best announced".
      if (id !== 'auto') return id;
    } catch { /* logged below */ }
    this.#invalid(where, 'ceiling', value, 'a ceiling must be a ladder rung');
    return null;
  }

  intentDefaults(intentId) {
    const intents = this.#block().intents ?? {};
    if (intentId === DEFAULT_INTENT) return this.#settingsOf(intents[DEFAULT_INTENT], `intents.${DEFAULT_INTENT}`);
    if (!Object.hasOwn(intents, intentId)) return null;
    return this.#settingsOf(intents[intentId], `intents.${intentId}`);
  }

  contentClassFor({ collectionKey = null, libraryId = null, mediaKind = null } = {}) {
    const classes = this.#block().classes ?? {};
    return (collectionKey != null ? this.#classOf(classes.collections?.[collectionKey], `classes.collections.${collectionKey}`) : null)
      ?? (libraryId != null ? this.#classOf(classes.libraries?.[libraryId], `classes.libraries.${libraryId}`) : null)
      ?? (MUSIC_KINDS.has(mediaKind) ? CONTENT_CLASS.music : CONTENT_CLASS.screen);
  }

  collectionDefaults(collectionKey) {
    return this.#settingsOf(this.#block().defaults?.collections?.[collectionKey], `defaults.collections.${collectionKey}`);
  }

  libraryDefaults(libraryId) {
    return this.#settingsOf(this.#block().defaults?.libraries?.[libraryId], `defaults.libraries.${libraryId}`);
  }

  ceilingFor({ deviceId = null, network = null } = {}) {
    if (!network) return null;
    const c = this.#block().ceilings ?? {};
    const forDevice = deviceId != null
      ? this.#ceilingOf(c.devices?.[deviceId]?.[network], `ceilings.devices.${deviceId}.${network}`)
      : null;
    return forDevice ?? (network === 'devices' ? null : this.#ceilingOf(c[network], `ceilings.${network}`));
  }
}

export default PlayerConfigContextPolicy;
