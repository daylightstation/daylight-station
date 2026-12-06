// collections.mjs — pure collection resolution for ArtMode. No DOM, no IO.
import { resolveSeasonal } from './seasonal.mjs';

// First 4-digit run in a (messy) date string → year, else null. "0000" → null.
export function parseYear(dateStr) {
  if (dateStr == null) return null;
  const m = String(dateStr).match(/\d{4}/);
  if (!m) return null;
  const y = Number(m[0]);
  return y > 0 ? y : null;
}

const includesCI = (hay, needle) =>
  String(hay ?? '').toLowerCase().includes(String(needle).toLowerCase());

// Build a predicate over an art entry { folder, meta }. Empty def → match-all.
// Date filters exclude entries with an unparseable year. Field filters are
// case-insensitive substring matches. `works` restricts to exact folder names.
export function buildArtPredicate(def = {}) {
  // `section` = the thematic subdir under a sectioned scope (art/<scope>/<section>/<work>/),
  // surfaced by artSource as meta.section; lets a collection scope to one section.
  const FIELDS = ['origin', 'medium', 'artist', 'department', 'category', 'display', 'section'];
  return (entry) => {
    const meta = entry?.meta || {};
    if (def.dateMin != null || def.dateMax != null) {
      const year = parseYear(meta.date);
      if (year == null) return false;
      if (def.dateMin != null && year < def.dateMin) return false;
      if (def.dateMax != null && year > def.dateMax) return false;
    }
    for (const f of FIELDS) {
      if (def[f] != null && !includesCI(meta[f], def[f])) return false;
    }
    if (Array.isArray(def.works) && def.works.length > 0) {
      if (!def.works.includes(entry.folder)) return false;
    }
    return true;
  };
}

// Hybrid membership (ArtMode "Model C"): a work belongs to collection `key` if the
// rule matches OR it's hand-tagged with the collection name — but hidden/flagged
// works are never shown, and an explicit `exclude` (or hide/flag) overrides a match.
// Pure; the single source of truth for "is this work in this collection?".
export function isMember(key, def = {}, entry) {
  const meta = entry?.meta || {};
  if (meta.hidden === true) return false;
  if (meta.flagged === true) return false;
  if (Array.isArray(meta.exclude) && meta.exclude.includes(key)) return false;
  if (Array.isArray(meta.tags) && meta.tags.includes(key)) return true;
  return buildArtPredicate(def)(entry);
}

// Admin-side membership: would this work belong to collection `key` by rule OR
// hand-tag — IGNORING hidden/flagged/exclude. The Library uses this so a curator
// filtering to a collection sees ALL its candidates (including ones they've hidden
// or excluded) and can un-hide / re-include them. (isMember is the screensaver's
// stricter view, which drops those.)
export function matchesCollection(key, def = {}, entry) {
  const meta = entry?.meta || {};
  if (Array.isArray(meta.tags) && meta.tags.includes(key)) return true;
  return buildArtPredicate(def)(entry);
}

// Resolve a collection key against a defs map, falling back to `all` (or {}).
// A def carrying `seasonal:` is a shell: it is followed (by date, via `now`) to
// the leaf collection it names today; the returned key/def are the LEAF's, and
// `via` records the shell key. Depth-capped so a mis-configured loop can't spin.
export function resolveCollection(defs = {}, key, { now } = {}) {
  let k = key;
  let via = null;
  for (let depth = 0; depth < 4; depth += 1) {
    if (!(k && Object.prototype.hasOwnProperty.call(defs, k))) return via ? { key: 'all', def: defs.all || {}, via } : { key: 'all', def: defs.all || {} };
    const def = defs[k] || {};
    if (!def.seasonal) return via ? { key: k, def, via } : { key: k, def };
    via = via || k;
    k = resolveSeasonal(def.seasonal, now ?? new Date());
  }
  return via ? { key: 'all', def: defs.all || {}, via } : { key: 'all', def: defs.all || {} };
}

export default { parseYear, buildArtPredicate, isMember, matchesCollection, resolveCollection };
