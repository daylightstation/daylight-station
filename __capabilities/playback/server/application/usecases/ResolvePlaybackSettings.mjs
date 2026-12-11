/**
 * Which playback settings apply to one item for one viewer, and why.
 * Spec: "Playback context layer". Every player asks this before it plays an item.
 */
import { resolvePlaybackSettings } from '../../domain/settings/resolvePlaybackSettings.mjs';
import {
  CONTENT_CLASS, DEFAULT_INTENT, contentClassOf, intentIdOf, settingsOf,
} from '../../domain/settings/vocabulary.mjs';
import { isSafeKey, ownGet } from '../../domain/settings/safeKeys.mjs';
import { collectionKeyOf } from '../services/collectionKeyOf.mjs';
import { ValidationError } from '#domains/core/errors/index.mjs';

const NO_LOG = Object.freeze({ debug() {}, info() {}, warn() {}, error() {} });

/** `source:rest`, with no segment (split on ':' and '/') that names a prototype. */
function contentIdOf(value) {
  const compound = typeof value === 'string' ? value.trim() : '';
  if (!compound) throw new ValidationError('contentId is required', { field: 'contentId', value });
  const colon = compound.indexOf(':');
  if (colon < 1 || colon === compound.length - 1) {
    throw new ValidationError('contentId must be source:id', { field: 'contentId', value });
  }
  if (compound.split(/[:/]/).some((segment) => segment !== '' && !isSafeKey(segment))) {
    throw new ValidationError('contentId is not allowed', { field: 'contentId', value });
  }
  return compound;
}

const LIST_ID = /^[A-Za-z0-9._:/-]+$/;
const MAX_LIST_ID = 128;

/** The household list a play came from: absent, or a short plain id. */
function listIdOf(value) {
  if (value == null || value === '') return null;
  if (typeof value !== 'string' || value.length > MAX_LIST_ID || !LIST_ID.test(value)) {
    throw new ValidationError(`listId must be at most ${MAX_LIST_ID} characters of A-Z a-z 0-9 . _ : / -`, { field: 'listId', value });
  }
  return value;
}

function personIdOf(value) {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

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
  constructor({ contentCatalog, preferenceRepository, contextPolicy, viewerDirectory, logger = NO_LOG }) {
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
    const { context, item, resolved } = await this.#contextAndItem({ contentId, deviceId, participantId, intent, listId });
    const options = await this.#qualityOptions(item, resolved, context);
    // Explicit values come from the request: a bad one is the caller's error. `{}` means none.
    const hasExplicit = explicit != null && !(typeof explicit === 'object' && Object.keys(explicit).length === 0);
    const explicitValues = hasExplicit ? settingsOf(explicit, { strict: true }) : undefined;
    const prefs = await this.#readPreferences(context.personId);
    const forCollection = ownGet(ownGet(prefs, 'collections'), context.collectionKey);
    const layers = {
      explicit: explicitValues,
      remembered: context.intent === DEFAULT_INTENT ? undefined : ownGet(forCollection, context.intent),
      intent: this.#policy.intentDefaults(context.intent) ?? undefined,
      rememberedDefault: ownGet(forCollection, DEFAULT_INTENT),
      collection: this.#policy.collectionDefaults(context.collectionKey) ?? undefined,
      library: this.#policy.libraryDefaults(context.libraryId) ?? undefined,
      personClass: ownGet(ownGet(prefs, 'classDefaults'), context.contentClass),
    };
    // Under the default intent, "remembered" and "rememberedDefault" are the same memory.
    if (context.intent === DEFAULT_INTENT) { layers.remembered = layers.rememberedDefault; delete layers.rememberedDefault; }
    const ceiling = this.#policy.ceilingFor({ deviceId, network });
    const settings = resolvePlaybackSettings({
      contentClass: context.contentClass, layers, ceiling, options: options ? options.map((o) => o.id) : null,
    });
    this.#logger.debug?.('playback.settings.resolved', {
      ...context, deviceId, network,
      playbackRate: settings.playbackRate.value, rateSource: settings.playbackRate.source,
      quality: settings.quality.value, qualitySource: settings.quality.source, capped: settings.quality.capped,
      fitted: settings.quality.fitted ?? null,
    });
    return { context, settings, ...(options ? { options } : {}) };
  }

  /**
   * A person's remembered settings, or {} when there is no person or the store cannot be read.
   * Resolving only reads, so an unreadable file degrades to "nothing remembered"; writers
   * (RecordPlaybackChoice) let the error through instead.
   */
  async #readPreferences(personId) {
    if (!personId) return {};
    try {
      return (await this.#prefs.findPreferences(personId)) ?? {};
    } catch (error) {
      this.#logger.warn?.('playback.settings.preferences_unreadable', { personId, code: error?.code ?? null, error: error?.message });
      return {};
    }
  }

  /**
   * The settings context of one play. Shared with RecordPlaybackChoice so both key the same way.
   * `resolved` says the catalog found the item (else the key falls back to the content id);
   * `intentKnown` says the asked intent is configured (else `intent` is the default).
   */
  async contextFor(request) {
    return (await this.#contextAndItem(request)).context;
  }

  /**
   * The qualities the item announces, or null when the item is unknown (nothing to fit
   * to). A failing catalog degrades to null: settings still resolve.
   */
  async #qualityOptions(item, resolved, context) {
    if (!item || !resolved || typeof this.#catalog.qualityOptions !== 'function') return null;
    try {
      const options = await this.#catalog.qualityOptions(item, resolved);
      return Array.isArray(options) && options.length ? options : null;
    } catch (error) {
      this.#logger.warn?.('playback.settings.options_failed', { collectionKey: context.collectionKey, error: error?.message });
      return null;
    }
  }

  async #contextAndItem({ contentId, deviceId = null, participantId = null, intent = null, listId = null }) {
    const compound = contentIdOf(contentId);
    const list = listIdOf(listId);
    const askedIntent = intentIdOf(intent);
    const { item, libraryId, resolved } = await this.#lookup(compound);
    const collectionKey = collectionKeyOf(item ?? { id: compound }, { listId: list }) ?? compound;
    const intentKnown = this.#policy.intentDefaults(askedIntent) != null;
    const contentClass = contentClassOf(
      this.#policy.contentClassFor({ collectionKey, libraryId, mediaKind: item?.metadata?.type ?? null }),
    ) ?? CONTENT_CLASS.screen;
    const context = {
      personId: personIdOf(this.#viewers.personFor({ participantId, deviceId })),
      collectionKey,
      contentClass,
      intent: intentKnown ? askedIntent : DEFAULT_INTENT,
      libraryId,
      resolved: item != null,
      intentKnown,
    };
    return { context, item, resolved };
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
    if (!resolved) return { item: null, libraryId: null, resolved: null };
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
    return { item, libraryId, resolved };
  }
}
