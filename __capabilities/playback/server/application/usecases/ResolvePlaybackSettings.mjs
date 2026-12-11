/**
 * Which playback settings apply to one item for one viewer, and why.
 * Spec: "Playback context layer". Every player asks this before it plays an item.
 */
import { resolvePlaybackSettings } from '../../domain/settings/resolvePlaybackSettings.mjs';
import { DEFAULT_INTENT, intentIdOf } from '../../domain/settings/vocabulary.mjs';
import { collectionKeyOf } from '../services/collectionKeyOf.mjs';
import { ValidationError } from '#domains/core/errors/index.mjs';

export class ResolvePlaybackSettings {
  #catalog; #prefs; #policy; #viewers; #logger;

  /**
   * @param {object} deps
   * @param {object} deps.contentCatalog - resolveSource, resolve?, getItem, progressNamespace
   * @param {import('../ports/IPlaybackPreferenceRepository.mjs').IPlaybackPreferenceRepository} deps.preferenceRepository
   * @param {import('../ports/IPlaybackContextPolicy.mjs').IPlaybackContextPolicy} deps.contextPolicy
   * @param {import('../ports/IViewerDirectory.mjs').IViewerDirectory} deps.viewerDirectory
   * @param {object} [deps.logger]
   */
  constructor({ contentCatalog, preferenceRepository, contextPolicy, viewerDirectory, logger = console }) {
    if (!contentCatalog || !preferenceRepository || !contextPolicy || !viewerDirectory) {
      throw new Error('ResolvePlaybackSettings requires contentCatalog, preferenceRepository, contextPolicy, viewerDirectory');
    }
    this.#catalog = contentCatalog;
    this.#prefs = preferenceRepository;
    this.#policy = contextPolicy;
    this.#viewers = viewerDirectory;
    this.#logger = logger;
  }

  async execute({ contentId, deviceId = null, participantId = null, intent = null, network = null, listId = null, explicit = null }) {
    const context = await this.contextFor({ contentId, deviceId, participantId, intent, listId });
    const prefs = context.personId ? (await this.#prefs.findPreferences(context.personId)) ?? {} : {};
    const forCollection = prefs.collections?.[context.collectionKey] ?? {};
    const layers = {
      explicit: explicit ?? undefined,
      remembered: context.intent === DEFAULT_INTENT ? undefined : forCollection[context.intent],
      intent: this.#policy.intentDefaults(context.intent) ?? undefined,
      rememberedDefault: forCollection[DEFAULT_INTENT],
      collection: this.#policy.collectionDefaults(context.collectionKey) ?? undefined,
      library: this.#policy.libraryDefaults(context.libraryId) ?? undefined,
      personClass: prefs.classDefaults?.[context.contentClass],
    };
    // Under the default intent, "remembered" and "rememberedDefault" are the same memory.
    if (context.intent === DEFAULT_INTENT) { layers.remembered = layers.rememberedDefault; delete layers.rememberedDefault; }
    const ceiling = this.#policy.ceilingFor({ deviceId, network });
    const settings = resolvePlaybackSettings({ contentClass: context.contentClass, layers, ceiling });
    this.#logger.debug?.('playback.settings.resolved', {
      ...context, deviceId, network,
      playbackRate: settings.playbackRate.value, rateSource: settings.playbackRate.source,
      quality: settings.quality.value, qualitySource: settings.quality.source, capped: settings.quality.capped,
    });
    return { context, settings };
  }

  /** The settings context of one play. Shared with RecordPlaybackChoice so both key the same way. */
  async contextFor({ contentId, deviceId = null, participantId = null, intent = null, listId = null }) {
    const compound = typeof contentId === 'string' ? contentId.trim() : '';
    if (!compound) throw new ValidationError('contentId is required', { field: 'contentId', value: contentId });
    const askedIntent = intentIdOf(intent);
    const { item, libraryId } = await this.#lookup(compound);
    const collectionKey = collectionKeyOf(item ?? { id: compound }, { listId }) ?? compound;
    const knownIntent = this.#policy.intentDefaults(askedIntent) != null ? askedIntent : DEFAULT_INTENT;
    return {
      personId: this.#viewers.personFor({ participantId, deviceId }) ?? null,
      collectionKey,
      contentClass: this.#policy.contentClassFor({ collectionKey, libraryId, mediaKind: item?.metadata?.type ?? null }),
      intent: knownIntent,
      libraryId,
    };
  }

  /**
   * The item and its library (progress namespace), looked up the way RecordPlaybackProgress
   * does: by the id's own prefix, then by the whole id. A miss or a failing source answers
   * null for that part; settings still resolve from what is left.
   */
  async #lookup(compound) {
    const prefix = compound.includes(':') ? compound.slice(0, compound.indexOf(':')) : compound;
    const resolved = this.#catalog.resolveSource(prefix, compound)
      ?? this.#catalog.resolve?.(compound)
      ?? null;
    if (!resolved) return { item: null, libraryId: null };
    let item = null;
    let libraryId = null;
    try {
      libraryId = (await this.#catalog.progressNamespace(resolved, compound)) ?? null;
    } catch (error) {
      this.#logger.warn?.('playback.settings.item_lookup_failed', { contentId: compound, part: 'library', error: error?.message });
    }
    try {
      item = (await this.#catalog.getItem(resolved, compound)) ?? null;
    } catch (error) {
      this.#logger.warn?.('playback.settings.item_lookup_failed', { contentId: compound, part: 'item', error: error?.message });
    }
    return { item, libraryId };
  }
}
