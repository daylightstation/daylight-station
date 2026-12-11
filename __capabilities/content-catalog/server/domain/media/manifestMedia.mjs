/**
 * A flat-file collection's own declaration of what it is: the optional `kind:`
 * and `terms:` of its `manifest.yml` (spec "Flat-file manifests").
 *
 * ```yaml
 * kind: poems          # one of the fixed list
 * terms:               # optional; overrides single words of the kind's row
 *   unit: poem
 * ```
 *
 * A manifest with no `kind` is `unknown` (the default words). Nothing guesses.
 *
 * @module content-catalog/domain/media/manifestMedia
 */
import { normalizeKind } from './mediaKinds.mjs';
import { validateTermsOverride } from './mediaTerms.mjs';

/**
 * The media facts a manifest gives its collection and items: `mediaKind` and
 * `mediaTerms` (only the valid parts; an invalid kind is left out, so the
 * collection is unknown).
 * @param {Object|null} manifest
 * @returns {{mediaKind?: string, mediaTerms?: Object}}
 */
export function manifestMediaFacts(manifest) {
  if (!manifest || typeof manifest !== 'object') return {};
  const facts = {};
  const kind = normalizeKind(manifest.kind);
  if (kind) facts.mediaKind = kind;
  if (manifest.terms != null) {
    const { terms } = validateTermsOverride(manifest.terms);
    if (Object.keys(terms).length) facts.mediaTerms = terms;
  }
  return facts;
}

/**
 * What is wrong with a manifest's `kind` and `terms`, for the startup check.
 * @param {Object|null} manifest
 * @returns {Array<{field: string, value: *}>} empty when both are absent or valid
 */
export function manifestMediaProblems(manifest) {
  if (!manifest || typeof manifest !== 'object') return [];
  const problems = [];
  if (manifest.kind != null && !normalizeKind(manifest.kind)) problems.push({ field: 'kind', value: manifest.kind });
  if (manifest.terms != null) {
    for (const key of validateTermsOverride(manifest.terms).invalid) {
      problems.push({ field: key === 'terms' ? 'terms' : `terms.${key}`, value: key === 'terms' ? manifest.terms : (key.startsWith('roles.') ? manifest.terms?.roles?.[key.slice(6)] : manifest.terms?.[key]) });
    }
  }
  return problems;
}

/**
 * Logs each problem of each collection's manifest once (`content.manifest.invalid`).
 * @param {Array<{file: string, manifest: Object|null}>} manifests
 * @param {Object} [logger]
 * @returns {number} how many problems were logged
 */
export function reportManifestProblems(manifests, logger) {
  let logged = 0;
  for (const { file, manifest } of manifests || []) {
    for (const problem of manifestMediaProblems(manifest)) {
      logger?.warn?.('content.manifest.invalid', { file, field: problem.field, value: problem.value });
      logged += 1;
    }
  }
  return logged;
}

export default { manifestMediaFacts, manifestMediaProblems, reportManifestProblems };
