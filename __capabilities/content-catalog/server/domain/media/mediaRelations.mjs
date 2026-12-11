/**
 * Relations: what an item is part of (`tree`), who made it (`credits`) and where
 * it was started from (`source`), so clients draw the context line, the person
 * line and "Go to" without guessing (spec section 3).
 *
 * Adapters fill `metadata.relations` ({tree, credits}) from what they know, with
 * these helpers; the queue and play routes add `source`.
 *
 * The person-line rule: the person line is the item's own maker
 * (`credits[role=maker]`); the container's owner (album artist, feed, anthology)
 * is in `tree` and is shown only under "Go to"; a compilation owner ("Various
 * Artists") is never a person.
 *
 * @module content-catalog/domain/media/mediaRelations
 */

const COMPILATION_OWNERS = new Set(['various artists', 'various', 'va', 'v.a.', 'v/a']);

/** Whether a name is a compilation owner, never a person ("Various Artists"). */
export function isCompilationOwner(name) {
  return typeof name === 'string' && COMPILATION_OWNERS.has(name.trim().toLowerCase());
}

/**
 * A maker line as separate names: split on " feat. ", " & " and ";". Compilation
 * owners and blanks are left out; duplicates once.
 * @param {string|null|undefined} text
 * @returns {string[]}
 */
export function splitMakerNames(text) {
  if (typeof text !== 'string' || !text.trim()) return [];
  const names = text.split(/\s+(?:feat\.|ft\.|featuring)\s+|\s+&\s+|\s*;\s*/i)
    .map((name) => name.trim())
    .filter((name) => name && !isCompilationOwner(name));
  return [...new Set(names)];
}

/** One tree entry, or null without a title. */
export function treeNode(role, kind, { id = null, title = null, ...extra } = {}) {
  if (typeof title !== 'string' || !title.trim()) return null;
  return { role, kind, id: id == null || id === '' ? null : String(id), title: title.trim(), ...extra };
}

/** One credit, or null without a name (or when the name is a compilation owner). */
export function credit(role, label, name, id = null) {
  if (typeof name !== 'string' || !name.trim() || isCompilationOwner(name)) return null;
  return { role, label, name: name.trim(), ...(id != null && id !== '' ? { id: String(id) } : {}) };
}

/**
 * A relations block from parts; empty parts are left out.
 * @param {{tree?: Array, credits?: Array, source?: Object|null}} parts
 */
export function buildRelations({ tree = [], credits = [], source = null } = {}) {
  return {
    tree: (tree || []).filter(Boolean),
    credits: (credits || []).filter(Boolean),
    ...(source ? { source } : {}),
  };
}

/**
 * The launch source the queue or play route knows, or null.
 * @param {{id?: string, kind?: string|null, title?: string|null, ordinal?: number, count?: number}} s
 */
export function launchSource({ id, kind = null, title = null, ordinal = null, count = null } = {}) {
  if (typeof id !== 'string' || !id) return null;
  return {
    kind: kind ?? null,
    id,
    title: typeof title === 'string' && title.trim() ? title.trim() : null,
    ...(Number.isInteger(ordinal) && ordinal > 0 ? { ordinal } : {}),
    ...(Number.isInteger(count) && count > 0 ? { count } : {}),
  };
}

/**
 * The relations an item carries (`metadata.relations`), normalized, with `source`
 * when given.
 */
export function relationsOf(item, source = null) {
  const declared = item?.metadata?.relations ?? item?.relations ?? null;
  return buildRelations({
    tree: Array.isArray(declared?.tree) ? declared.tree : [],
    credits: Array.isArray(declared?.credits) ? declared.credits : [],
    source: source ?? declared?.source ?? null,
  });
}

export default { isCompilationOwner, splitMakerNames, treeNode, credit, buildRelations, launchSource, relationsOf };
