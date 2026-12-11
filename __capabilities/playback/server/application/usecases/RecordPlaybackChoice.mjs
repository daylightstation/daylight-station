/**
 * Remember an explicit playback choice against its context (spec: "What gets remembered").
 * Automatic changes (step-down, ceiling, resume clamp) must never call this.
 *
 * scope 'collection' (the default) writes person x collection x intent;
 * scope 'class' writes the person's class default ("for all lectures").
 */
import { settingsOf } from '../../domain/settings/vocabulary.mjs';
import { ownGet, ownSet } from '../../domain/settings/safeKeys.mjs';
import { ValidationError } from '#domains/core/errors/index.mjs';

const SCOPES = new Set(['collection', 'class']);
const NO_LOG = Object.freeze({ debug() {}, info() {}, warn() {}, error() {} });
const isMap = (v) => v != null && typeof v === 'object' && !Array.isArray(v);

/** obj[key] when it is an own mapping, else a fresh own {} set on obj. */
function ownMap(obj, key) {
  const at = ownGet(obj, key);
  return isMap(at) ? at : ownSet(obj, key, {});
}

export class RecordPlaybackChoice {
  #prefs; #resolver; #logger;

  /**
   * @param {object} deps
   * @param {import('../ports/IPlaybackPreferenceRepository.mjs').IPlaybackPreferenceRepository} deps.preferenceRepository
   * @param {{contextFor: Function}} deps.settingsResolver - ResolvePlaybackSettings, so both key the same way
   * @param {object} [deps.logger]
   */
  constructor({ preferenceRepository, settingsResolver, logger = NO_LOG }) {
    if (!preferenceRepository || !settingsResolver) throw new Error('RecordPlaybackChoice requires preferenceRepository and settingsResolver');
    this.#prefs = preferenceRepository;
    this.#resolver = settingsResolver;
    this.#logger = logger;
  }

  async execute({ contentId, deviceId = null, participantId = null, intent = null, listId = null, scope = 'collection', choice }) {
    if (!SCOPES.has(scope)) throw new ValidationError('scope must be collection or class', { field: 'scope', value: scope });
    const values = settingsOf(choice, { strict: true });
    const context = await this.#resolver.contextFor({ contentId, deviceId, participantId, intent, listId });
    if (!context.personId) return { saved: false, reason: 'no-person' };
    // An unresolved item is keyed by its raw content id; a memory there would never be read back.
    if (!context.resolved) return { saved: false, reason: 'item-unresolved' };
    // contextFor maps an unconfigured intent to default; saving would overwrite the default memory.
    if (scope === 'collection' && !context.intentKnown) return { saved: false, reason: 'unknown-intent' };
    // A corrupt store throws here and nothing is written over it.
    const found = await this.#prefs.findPreferences(context.personId);
    const doc = isMap(found) ? structuredClone(found) : {};
    if (scope === 'class') {
      const classes = ownMap(doc, 'classDefaults');
      ownSet(classes, context.contentClass, { ...ownGet(classes, context.contentClass), ...values });
    } else {
      const forCollection = ownMap(ownMap(doc, 'collections'), context.collectionKey);
      ownSet(forCollection, context.intent, { ...ownGet(forCollection, context.intent), ...values });
    }
    await this.#prefs.savePreferences(context.personId, doc);
    this.#logger.info?.('playback.settings.choice', { ...context, scope, ...values });
    return { saved: true, context, scope, values };
  }
}
