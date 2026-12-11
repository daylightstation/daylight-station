/**
 * Remember an explicit playback choice against its context (spec: "What gets remembered").
 * Automatic changes (step-down, ceiling, resume clamp) must never call this.
 *
 * scope 'collection' (the default) writes person x collection x intent;
 * scope 'class' writes the person's class default ("for all lectures").
 */
import { playbackRateOf, qualityOf, autoAdjustOf } from '../../domain/settings/vocabulary.mjs';
import { ValidationError } from '#domains/core/errors/index.mjs';

const CHECK = { playbackRate: playbackRateOf, quality: qualityOf, autoAdjust: autoAdjustOf };
const SCOPES = new Set(['collection', 'class']);

function validChoice(choice) {
  const out = {};
  if (choice && typeof choice === 'object') {
    for (const [name, check] of Object.entries(CHECK)) if (choice[name] != null) out[name] = check(choice[name]);
  }
  if (Object.keys(out).length === 0) {
    throw new ValidationError('choice must name playbackRate, quality or autoAdjust', { field: 'choice', value: choice });
  }
  return out;
}

export class RecordPlaybackChoice {
  #prefs; #resolver; #logger;

  /**
   * @param {object} deps
   * @param {import('../ports/IPlaybackPreferenceRepository.mjs').IPlaybackPreferenceRepository} deps.preferenceRepository
   * @param {{contextFor: Function}} deps.settingsResolver - ResolvePlaybackSettings, so both key the same way
   * @param {object} [deps.logger]
   */
  constructor({ preferenceRepository, settingsResolver, logger = console }) {
    if (!preferenceRepository || !settingsResolver) throw new Error('RecordPlaybackChoice requires preferenceRepository and settingsResolver');
    this.#prefs = preferenceRepository;
    this.#resolver = settingsResolver;
    this.#logger = logger;
  }

  async execute({ contentId, deviceId = null, participantId = null, intent = null, listId = null, scope = 'collection', choice }) {
    if (!SCOPES.has(scope)) throw new ValidationError('scope must be collection or class', { field: 'scope', value: scope });
    const values = validChoice(choice);
    const context = await this.#resolver.contextFor({ contentId, deviceId, participantId, intent, listId });
    if (!context.personId) return { saved: false, reason: 'no-person' };
    const doc = structuredClone((await this.#prefs.findPreferences(context.personId)) ?? {});
    if (scope === 'class') {
      doc.classDefaults ??= {};
      doc.classDefaults[context.contentClass] = { ...doc.classDefaults[context.contentClass], ...values };
    } else {
      doc.collections ??= {};
      doc.collections[context.collectionKey] ??= {};
      const at = doc.collections[context.collectionKey];
      at[context.intent] = { ...at[context.intent], ...values };
    }
    await this.#prefs.savePreferences(context.personId, doc);
    this.#logger.info?.('playback.settings.choice', { ...context, scope, ...values });
    return { saved: true, context, scope, values };
  }
}
