import path from 'path';
import {
  buildContainedPath,
  dirExists,
  listYamlFiles,
  loadYamlSafe,
  resolveYamlPath,
} from '#system/utils/FileIO.mjs';
import { SEGMENT_KEYS } from '#shared/contracts/content-segments/editModel.mjs';

export { SEGMENT_KEYS };

/**
 * Reads surround sidecars and their works as timed segment lists, for the
 * `surround-segments` saved-query source.
 *
 * Deliberately not the playback capability's surround store: content-catalog
 * may not import it, and the queue source needs only the timing and the
 * segment facts (kind, song, confidence), none of the frame. The two trees and
 * their pairing rules are the same:
 *
 * - `<rootDir>/<works>/*.yml` are sidecars: `match.contentId`, `work`,
 *   `spans: [[start, end], ...]` and `confidence: [...]`, both positional
 *   against the work's segments.
 * - `<libraryDir>/<domain>/**\/<work>.yml` is the work, where `<domain>` is the
 *   first folder of `<works>` and `<work>` is the sidecar's `composer/slug`.
 *   Its segments come from `segments:` or from nested `groups:`, flattened in
 *   order.
 *
 * Files and folders starting with `_` are authoring scaffolding and skipped.
 * Never throws: an unreadable file is skipped, a missing work is logged.
 */

const asArray = (v) => (Array.isArray(v) ? v : []);
const isPlainObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const isReserved = (relPath) => relPath.split('/').some((part) => part.startsWith('_'));

/**
 * A work's segments in play order: the first non-empty flat list, else the
 * `groups:` tree walked depth-first (a group's own segments before its
 * children's).
 * @param {Object} work
 * @returns {Object[]}
 */
export function flattenWorkSegments(work) {
  if (!isPlainObject(work)) return [];
  for (const key of SEGMENT_KEYS) {
    const list = asArray(work[key]).filter(isPlainObject);
    if (list.length) return list;
  }
  const out = [];
  const walk = (groups) => {
    for (const group of asArray(groups)) {
      if (!isPlainObject(group)) continue;
      for (const segment of asArray(group.segments)) if (isPlainObject(segment)) out.push(segment);
      walk(group.groups);
    }
  };
  walk(work.groups);
  return out;
}

/**
 * The work file a sidecar's `work:` names, as an absolute path: directly at
 * `<libraryRoot>/<work>.yml`, else the first file whose path ends in
 * `/<work>` (a corpus may file works under grouping folders above the
 * composer folder). `index` is the library's `listYamlFiles` listing, or a
 * function returning it, so callers can build it once and only when needed.
 * @param {string|null} libraryRoot - `<libraryDir>/<domain>`
 * @param {string} work - e.g. `tabernacle/1995-christmas`
 * @param {string[]|(() => string[])} [index]
 * @returns {string|null}
 */
export function resolveWorkPath(libraryRoot, work, index) {
  if (!libraryRoot || typeof work !== 'string' || !work.trim()) return null;
  const probe = (p) => { try { return p ? resolveYamlPath(p) : null; } catch { return null; } };
  const found = probe(buildContainedPath(libraryRoot, work.trim()));
  if (found) return found;
  const list = typeof index === 'function' ? index() : index ?? listYamlFiles(libraryRoot, { recursive: true });
  const match = (list ?? []).find((rel) => !isReserved(rel) && rel.endsWith(`/${work.trim()}`));
  return match ? probe(path.join(libraryRoot, match)) : null;
}

const spanOf = (entry) => (Array.isArray(entry) && entry.length >= 2
  ? { start: entry[0], end: entry[1] }
  : { start: undefined, end: undefined });

/**
 * One sidecar and its work as a segment sidecar (see segmentItems).
 * @param {{ doc: Object, work: Object }} input
 */
export function pairSidecar({ doc, work }) {
  const spans = asArray(doc?.spans);
  const confidence = asArray(doc?.confidence);
  const piece = isPlainObject(doc?.piece) ? doc.piece : {};
  return {
    contentId: String(doc?.match?.contentId),
    title: piece.title ?? work?.title ?? doc?.match?.title ?? '',
    year: piece.year ?? work?.year ?? null,
    segments: flattenWorkSegments(work).map((segment, i) => ({
      ...segment,
      ...spanOf(spans[i]),
      confidence: confidence[i] ?? undefined,
    })),
  };
}

export class YamlSurroundSegmentReader {
  #rootDir;
  #libraryDir;
  #logger;

  /**
   * @param {Object} options
   * @param {string} options.rootDir - Sidecar tree (data/content/surround)
   * @param {string} options.libraryDir - Work tree (data/content/library)
   * @param {Object} [options.logger]
   */
  constructor({ rootDir, libraryDir, logger = null }) {
    this.#rootDir = path.resolve(rootDir);
    this.#libraryDir = path.resolve(libraryDir);
    this.#logger = logger;
  }

  /**
   * @param {string} works - Sidecar folder under the surround tree, e.g. `season/choir`
   * @returns {Array<import('../../domain/services/surroundSegments.mjs').SegmentSidecar>}
   */
  read(works) {
    if (typeof works !== 'string' || !works.trim()) return [];
    const folder = buildContainedPath(this.#rootDir, works.trim());
    if (!folder || !dirExists(folder)) return [];
    const domain = path.relative(this.#rootDir, folder).split(path.sep)[0];
    const libraryRoot = buildContainedPath(this.#libraryDir, domain);

    const out = [];
    let libraryIndex = null;
    for (const name of listYamlFiles(folder, { recursive: true })) {
      if (isReserved(name)) continue;
      const doc = loadYamlSafe(path.join(folder, name));
      if (!isPlainObject(doc) || !doc.match?.contentId || typeof doc.work !== 'string') continue;
      const workPath = resolveWorkPath(libraryRoot, doc.work,
        () => (libraryIndex ??= listYamlFiles(libraryRoot, { recursive: true })));
      const work = workPath ? loadYamlSafe(workPath) : null;
      if (!isPlainObject(work)) {
        this.#logger?.warn?.('surround-segments.work.missing', { works, file: name, work: doc.work });
        continue;
      }
      out.push(pairSidecar({ doc, work }));
    }
    return out;
  }
}

export default YamlSurroundSegmentReader;
