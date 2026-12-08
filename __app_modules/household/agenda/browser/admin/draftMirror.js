/**
 * Durable copy of an unsaved plan draft in the browser's storage.
 *
 * The editor keeps its working copy in React state until the owner saves. A tab
 * discard, crash, reload or in-app navigation used to lose that copy with no
 * trace (2026-12-06). The mirror is written on every edit, so the next load of
 * the same plan can offer the edits back.
 *
 * Storage failures (quota, private mode, disabled storage) never throw: the
 * editor still works, it only loses this safety net.
 */

const PREFIX = 'agenda.draft.';
/** The fields an owner edits. Identity and lifecycle fields always come from the server. */
export const EDITABLE_FIELDS = Object.freeze(['title', 'scheduled_on', 'participants', 'list', 'activity_settings']);

const defaultStorage = () => {
  try { return typeof window !== 'undefined' ? window.localStorage : null; } catch { return null; }
};

export const mirrorKey = (seriesId, planId) => `${PREFIX}${seriesId}.${planId}`;

/** Record the current draft. Returns false when storage is unavailable. */
export function writeDraftMirror({ seriesId, planId, draft, at = Date.now(), storage = defaultStorage() }) {
  if (!storage || !draft) return false;
  const content = Object.fromEntries(EDITABLE_FIELDS.filter(field => Object.hasOwn(draft, field)).map(field => [field, draft[field]]));
  try {
    storage.setItem(mirrorKey(seriesId, planId), JSON.stringify({ v: 1, baseRevision: draft.revision, weekOf: draft.week_of, at, content }));
    return true;
  } catch {
    return false;
  }
}

/** The stored mirror for a plan, or null when absent or unreadable. */
export function readDraftMirror({ seriesId, planId, storage = defaultStorage() }) {
  if (!storage) return null;
  try {
    const raw = storage.getItem(mirrorKey(seriesId, planId));
    if (!raw) return null;
    const value = JSON.parse(raw);
    if (value?.v !== 1 || !value.content || typeof value.content !== 'object' || !Number.isFinite(value.at)) return null;
    return value;
  } catch {
    return null;
  }
}

export function clearDraftMirror({ seriesId, planId, storage = defaultStorage() }) {
  if (!storage) return;
  try { storage.removeItem(mirrorKey(seriesId, planId)); } catch { /* storage unavailable */ }
}

/** True when the mirror holds content that differs from the given plan document. */
export function mirrorDiffers(mirror, document) {
  if (!mirror || !document) return false;
  return EDITABLE_FIELDS.some(field => Object.hasOwn(mirror.content, field) &&
    JSON.stringify(mirror.content[field]) !== JSON.stringify(document[field]));
}

/** The server document with the mirror's edited fields laid over it. */
export function applyMirror(document, mirror) {
  const next = structuredClone(document);
  for (const field of EDITABLE_FIELDS) {
    if (Object.hasOwn(mirror.content, field)) next[field] = structuredClone(mirror.content[field]);
  }
  return next;
}
