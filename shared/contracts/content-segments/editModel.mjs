/**
 * Segment edit model: the tree the Content Segments editor and the sidecar
 * writer share. Pure ESM, no Node imports: the frontend imports this file too.
 *
 * EditModel = { shape: 'flat'|'groups', listKey, readOnly: string|null, root: Node[] }
 * Node = group   { type: 'group', id, title, kind, children: Node[] }
 *      | segment { type: 'segment', id, origin, name, kind, song, start, end,
 *                  confidence, handSet, confidenceSet }
 */

/** Work-file keys that can hold the flat segment list, in reader precedence order. */
export const SEGMENT_KEYS = ['segments', 'chapters', 'movements'];

/**
 * Leaves in reader order. Inside a group: its own segments first, then its
 * child groups (matches flattenWorkSegments). The root level is read in
 * document order: a loaded file's root is all segments (flat) or all groups,
 * and the writer files a run of root segments between groups as an untitled
 * section in place, so an edited root mixing the two plays as it stands.
 * @param {Object[]} root
 * @returns {Object[]}
 */
export function leavesOf(root) {
  const out = [];
  const walk = (nodes) => {
    const list = Array.isArray(nodes) ? nodes : [];
    for (const n of list) if (n?.type === 'segment') out.push(n);
    for (const n of list) if (n?.type === 'group') walk(n.children);
  };
  for (const n of Array.isArray(root) ? root : []) {
    if (n?.type === 'segment') out.push(n);
    else if (n?.type === 'group') walk(n.children);
  }
  return out;
}

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

/**
 * @param {Object} model
 * @param {{ duration?: number|null, kinds?: string[] }} [options]
 * @returns {{ ok: boolean, errors: Array<{ id: string|null, code: string, message: string }> }}
 */
export function validateModel(model, { duration = null, kinds = [] } = {}) {
  const errors = [];
  const add = (id, code, message) => errors.push({ id, code, message });
  if (model?.readOnly) add(null, 'read-only', `This file cannot be edited here: ${model.readOnly}`);

  const known = new Set(kinds);
  const walkGroups = (nodes, isRoot = false) => {
    let sawGroup = false;
    for (const n of Array.isArray(nodes) ? nodes : []) {
      if (n.type === 'group') {
        sawGroup = true;
        if (!Array.isArray(n.children) || n.children.length === 0) add(n.id, 'group-empty', 'A group needs at least one segment or group.');
        walkGroups(n.children);
      } else if (sawGroup && !isRoot) {
        add(n.id, 'group-order', 'A segment cannot follow a child group inside one group.');
      }
    }
  };
  walkGroups(model?.root, true);

  let prev = null;
  for (const leaf of leavesOf(model?.root)) {
    if (typeof leaf.name !== 'string' || !leaf.name.trim()) add(leaf.id, 'name-empty', 'A segment needs a name.');
    if (leaf.kind && known.size && !known.has(leaf.kind)) add(leaf.id, 'kind-unknown', `Unknown kind "${leaf.kind}".`);
    // A start with no end (the last start-timed segment of a sidecar without musicEndsAt) still
    // has to come after the one before it.
    if (isNum(leaf.start) && !isNum(leaf.end) && prev && leaf.start <= prev.start) add(leaf.id, 'out-of-order', 'A span starts before the previous one.');
    if (!isNum(leaf.start) || !isNum(leaf.end)) continue;
    if (leaf.start >= leaf.end) add(leaf.id, 'span-order', 'A span must start before it ends.');
    if (leaf.start < 0 || (isNum(duration) && leaf.end > duration)) add(leaf.id, 'span-range', 'A span must lie within the video.');
    if (prev) {
      if (leaf.start < prev.start) add(leaf.id, 'out-of-order', 'A span starts before the previous one.');
      else if (leaf.start < prev.end) add(leaf.id, 'overlap', 'A span overlaps the previous one.');
    }
    prev = leaf;
  }
  return { ok: errors.length === 0, errors };
}
