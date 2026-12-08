/**
 * Pure, immutable operations on the segment edit tree (see
 * shared/contracts/content-segments/editModel.mjs for the Node shape).
 * Every mutator returns a new root; unchanged subtrees are shared.
 */
import { leavesOf } from '../../../../../shared/contracts/content-segments/editModel.mjs';

export { leavesOf };

const isTimed = (l) => Number.isFinite(l.start) && Number.isFinite(l.end);

/** Rebuild the tree, replacing the child list `fn(list, parentNode|null)` returns for every list. */
function mapLists(nodes, fn, parent = null) {
  const list = fn(nodes, parent);
  let changed = list !== nodes;
  const out = list.map((n) => {
    if (n.type !== 'group') return n;
    const kids = mapLists(n.children, fn, n);
    if (kids === n.children) return n;
    changed = true;
    return { ...n, children: kids };
  });
  return changed ? out : nodes;
}

const mapSegment = (root, id, fn) => mapLists(root, (list) => (
  list.some((n) => n.id === id && n.type === 'segment')
    ? list.map((n) => (n.id === id && n.type === 'segment' ? fn(n) : n))
    : list));

function nextId(root) {
  let max = 0;
  const walk = (nodes) => nodes.forEach((n) => {
    const m = /^n(\d+)$/.exec(n.id || '');
    if (m) max = Math.max(max, Number(m[1]));
    if (n.children) walk(n.children);
  });
  walk(root);
  return `n${max + 1}`;
}

export function setSpan(root, id, [start, end]) {
  return mapSegment(root, id, (n) => ({ ...n, start, end, handSet: true }));
}

export function setFields(root, id, fields = {}) {
  return mapSegment(root, id, (n) => {
    const next = { ...n };
    for (const key of ['name', 'kind', 'song', 'confidence']) {
      if (key in fields && fields[key] !== undefined) next[key] = fields[key];
    }
    if (fields.confidence !== undefined) next.confidenceSet = true;
    return next;
  });
}

export function addSegment(root, [start, end]) {
  const id = nextId(root);
  const seg = {
    type: 'segment', id, origin: null, name: '', kind: 'song', song: null,
    start, end, confidence: 'verified', handSet: true, confidenceSet: false,
  };
  const timed = leavesOf(root).filter(isTimed);
  let prev = null;
  for (const l of timed) if (l.start <= start) prev = l;
  const next = prev ? null : timed.find((l) => l.start > start) || null;
  const anchor = prev || next;
  if (!anchor) return { root: [...root, seg], id };
  const out = mapLists(root, (list) => {
    const i = list.findIndex((n) => n.id === anchor.id);
    if (i < 0) return list;
    const at = prev ? i + 1 : i;
    return [...list.slice(0, at), seg, ...list.slice(at)];
  });
  return { root: out, id };
}

export function deleteSegment(root, id) {
  const prune = (nodes) => {
    const out = [];
    for (const n of nodes) {
      if (n.type === 'segment') { if (n.id !== id) out.push(n); continue; }
      const kids = prune(n.children);
      if (kids.length) out.push(kids === n.children ? n : { ...n, children: kids });
    }
    return out.length === nodes.length && out.every((n, i) => n === nodes[i]) ? nodes : out;
  };
  return prune(root);
}

/** True when a non-root list has a segment after a child group. */
const badOrder = (list) => {
  let sawGroup = false;
  return list.some((n) => (n.type === 'group' ? ((sawGroup = true), false) : sawGroup));
};

export function groupSegments(root, ids, title) {
  if (!Array.isArray(ids) || !ids.length) return root;
  const set = new Set(ids);
  const gid = nextId(root);
  let done = false;
  let blocked = false;
  const out = mapLists(root, (list, parent) => {
    if (done) return list;
    const idx = list.map((n, i) => (set.has(n.id) ? i : -1)).filter((i) => i >= 0);
    if (!idx.length) return list;
    const contiguous = idx.length === set.size
      && idx.every((i, k) => i === idx[0] + k)
      && idx.every((i) => list[i].type === 'segment');
    done = true;
    if (!contiguous) return list;
    const group = { type: 'group', id: gid, title, kind: 'section', children: list.slice(idx[0], idx[0] + idx.length) };
    const result = [...list.slice(0, idx[0]), group, ...list.slice(idx[0] + idx.length)];
    if (parent && badOrder(result)) { blocked = true; return list; }
    return result;
  });
  return done && !blocked ? out : root;
}

export function ungroup(root, groupId) {
  let blocked = false;
  const out = mapLists(root, (list, parent) => {
    const i = list.findIndex((n) => n.id === groupId && n.type === 'group');
    if (i < 0) return list;
    const result = [...list.slice(0, i), ...list[i].children, ...list.slice(i + 1)];
    if (parent && badOrder(result)) { blocked = true; return list; }
    return result;
  });
  return blocked ? root : out;
}

export function renameGroup(root, groupId, title) {
  return mapLists(root, (list) => (
    list.some((n) => n.id === groupId && n.type === 'group')
      ? list.map((n) => (n.id === groupId && n.type === 'group' ? { ...n, title } : n))
      : list));
}

/** Nearest timed leaves either side of `id`, in reader order (for RangeEditor bounds). */
export function neighboursOf(root, id) {
  const all = leavesOf(root);
  const at = all.findIndex((l) => l.id === id);
  if (at < 0) return { prev: null, next: null };
  const prev = [...all.slice(0, at)].reverse().find(isTimed) || null;
  const next = all.slice(at + 1).find(isTimed) || null;
  return { prev, next };
}

export function isDirty(saved, root) {
  return JSON.stringify(saved) !== JSON.stringify(root);
}

/**
 * Cut segment `id` in two at `at`: it keeps [start, at] and a new segment takes [at, end], right after
 * it in its list (same kind, no name yet, verified: a hand-made cut). Returns `{ root, id }` (the new
 * segment's id), or `{ root }` unchanged when `at` is not at least `minGap` inside the segment.
 */
export function splitSegment(root, id, at, minGap = 0.05) {
  const seg = leavesOf(root).find((l) => l.id === id);
  if (!seg || !isTimed(seg) || !(at >= seg.start + minGap && at <= seg.end - minGap)) return { root };
  const end = seg.end;
  const made = addSegment(setSpan(root, id, [seg.start, at]), [at, end]);
  return { root: setFields(made.root, made.id, { kind: seg.kind || 'song' }), id: made.id };
}

/**
 * The stretches of the recording no segment covers, at least `min` seconds long, in order:
 * `{ start, end, before, after }` where `before` / `after` are the segments either side (null at the
 * recording's start or end). The end of the recording counts only when `duration` is known.
 */
export function gapsOf(root, { min = 5, duration = null } = {}) {
  const timed = leavesOf(root).filter(isTimed).sort((a, b) => a.start - b.start);
  const out = [];
  const push = (start, end, before, after) => { if (end - start >= min) out.push({ start, end, before, after }); };
  let prev = null;
  let edge = 0;
  for (const l of timed) {
    push(edge, l.start, prev, l);
    edge = Math.max(edge, l.end);
    prev = l;
  }
  if (Number.isFinite(duration)) push(edge, duration, prev, null);
  return out;
}

// ---- start-timed recordings ------------------------------------------------
// A start-timed sidecar stores only in points: each segment ends where the next one starts (the
// last at the recording's end of music). Its boundaries are shared, so moving one edge moves the
// neighbour's too, and only the segment whose START moved counts as hand-set.

/**
 * Set segment `id` to `[start, end]` on a start-timed recording. A moved start is this segment's
 * (hand-set) and also the previous segment's end; a moved end is the next segment's start (that
 * segment becomes hand-set), or, on the last segment, the end of music (it becomes hand-set).
 */
export function setSpanJoined(root, id, [start, end]) {
  const ls = leavesOf(root);
  const k = ls.findIndex((l) => l.id === id);
  if (k < 0) return root;
  const me = ls[k];
  let out = root;
  if (start !== me.start) {
    out = mapSegment(out, id, (n) => ({ ...n, start, handSet: true }));
    if (k > 0) out = mapSegment(out, ls[k - 1].id, (n) => ({ ...n, end: start }));
  }
  if (end !== me.end) {
    if (k + 1 < ls.length) {
      out = mapSegment(out, id, (n) => ({ ...n, end }));
      out = mapSegment(out, ls[k + 1].id, (n) => ({ ...n, start: end, handSet: true }));
    } else {
      out = mapSegment(out, id, (n) => ({ ...n, end, handSet: true }));
    }
  }
  return out;
}

/**
 * Re-derive every end of a start-timed recording from the next segment's start (after a segment
 * was added, split or deleted). The last segment keeps its own end. Nothing is marked hand-set.
 */
export function joinStarts(root) {
  const ls = leavesOf(root);
  let out = root;
  ls.forEach((l, k) => {
    if (k + 1 >= ls.length || !Number.isFinite(l.start)) return;
    const end = Number.isFinite(ls[k + 1].start) ? ls[k + 1].start : null;
    if (end !== l.end) out = mapSegment(out, l.id, (n) => ({ ...n, end }));
  });
  return out;
}
