import { isDeepStrictEqual } from 'util';
import YAML from 'yaml';
import { flattenWorkSegments } from './YamlSurroundSegmentReader.mjs';
import { toEditModel, leavesOf, nameKeyOf, NAME_KEYS } from '../../domain/services/segmentEdit.mjs';
import {
  parseCst, stringifyAll, pairIndex, seqUnits, unitText, setSeq, reindent, seqPairText,
  replacePair, insertPairAfter, removePair, formatScalar, setScalar, commentsIn, raw, unsupported,
} from './yamlCstEdit.mjs';

/**
 * Pure text transforms behind the Content Segments writer: an edited model in,
 * the new sidecar and work texts out, made at the CST token level (see
 * yamlCstEdit.mjs) and checked by re-parsing before anyone writes them.
 * No I/O here; YamlSurroundSegmentWriter owns paths, locking and files.
 */

const asArray = (v) => (Array.isArray(v) ? v : []);
const isPlainObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const fail = (status, code, message, extra = {}) => Object.assign(new Error(message), { status, code, ...extra });
const str = (v) => (typeof v === 'string' ? v : '');
/** Times are stored in hundredths of a second. */
const round = (v) => Math.round(v * 100) / 100;
const timed = (l) => (typeof l.start === 'number' && typeof l.end === 'number' ? [l.start, l.end] : null);
/** Times compare and write in hundredths, so float noise from the editor never reads as an edit. */
const eqSpan = (a, b) => (!a && !b) || (!!a && !!b && round(a[0]) === round(b[0]) && round(a[1]) === round(b[1]));
const spanOrNull = (v) => (Array.isArray(v) ? v : null);
const confOf = (l) => (l.handSet && !l.confidenceSet ? 'verified' : l.confidence || null);
const omit = (o, keys) => Object.fromEntries(Object.entries(isPlainObject(o) ? o : {}).filter(([k]) => !keys.includes(k)));
const SEG_FIELDS = ['n', ...NAME_KEYS, 'kind', 'song'];
const GROUP_OWN = ['kind', 'title', 'segments', 'groups'];

/** Same list, ignoring trailing nulls the original never wrote. */
const sameList = (orig, next) => orig.length <= next.length
  && next.every((v, i) => isDeepStrictEqual(orig[i] ?? null, v));

/** Shape signature: leaves by origin, groups by id; any new node makes it differ. */
export const structureOf = (nodes) => JSON.stringify(asArray(nodes).map((n) => (n.type === 'group'
  ? { g: n.id, c: JSON.parse(structureOf(n.children)) } : n.origin ?? '+')));

// ---- sidecar --------------------------------------------------------------

export function buildSidecar(text, leaves, doc, date, timing = 'spans') {
  const { tokens, map } = parseCst(text);
  if (timing === 'starts') {
    const at = writeStarts(map, leaves, doc, date);
    writePerformers(map, leaves, doc);
    writeConfidence(map, leaves, doc, at);
    return stringifyAll(tokens);
  }
  const spans = leaves.map(timed);
  const origSpans = asArray(doc.spans);
  let si = pairIndex(map, 'spans');
  if (si < 0 && spans.some(Boolean)) {
    insertPairAfter(map, -1, seqPairText('spans', 0, spans.map((s) => reindent(newSpan(s, date), 2))));
    si = map.items.length - 1;
  } else if (si >= 0 && !(origSpans.length <= spans.length && spans.every((sp, i) => eqSpan(spanOrNull(origSpans[i]), sp)))) {
    const pair = map.items[si];
    if (pair.value?.type !== 'block-seq') throw unsupported('spans are not a block list');
    const { indent, units, tail } = seqUnits(pair);
    const used = new Set();
    const texts = leaves.map((l, k) => {
      if (l.origin == null || !units[l.origin] || used.has(l.origin)) return reindent(newSpan(spans[k], date), indent);
      used.add(l.origin);
      editSpan(units[l.origin].item, spans[k], origSpans[l.origin], date);
      return unitText(units[l.origin], indent);
    });
    if (texts.length) setSeq(pair, texts, tail, indent);
    else replacePair(map, si, 'spans: []\n', 0);
  }
  writeConfidence(map, leaves, doc, si);
  return stringifyAll(tokens);
}

/** `confidence:` as one flow list, positional with the leaves; added after pair `after` when new. */
function writeConfidence(map, leaves, doc, after) {
  const conf = leaves.map(confOf);
  const origConf = asArray(doc.confidence);
  const ci = pairIndex(map, 'confidence');
  const flow = `[${conf.map((c) => formatScalar(c, { inFlow: true })).join(', ')}]`;
  if (ci < 0 && conf.some(Boolean)) insertPairAfter(map, after, `confidence: ${flow}\n`);
  else if (ci >= 0 && !sameList(origConf, conf)) {
    const value = map.items[ci].value;
    if (value?.type === 'flow-collection') map.items[ci].value = raw(flow, value.end.slice(1));
    else if (value?.type === 'block-seq') throw unsupported('confidence is not a one-line list');
    else replacePair(map, ci, `confidence: ${flow}\n`, 0);
  }
}

// ---- starts form ----------------------------------------------------------

const startOf = (l) => (typeof l.start === 'number' ? round(l.start) : null);
const eqNum = (a, b) => (a ?? null) === (b ?? null) || (typeof a === 'number' && typeof b === 'number' && round(a) === round(b));

/**
 * `starts:` from the leaves' in points (null stays null), and `musicEndsAt` from the last leaf's end.
 * A one-line `[..]` list is rewritten as one line, keeping its trailing comment; a block list keeps
 * every kept item's own line and comment (a changed one gets ` · hand-set <date>`), and a new item is
 * commented `hand-set <date> (Content Segments)`. Returns the index of the pair new keys go after.
 */
function writeStarts(map, leaves, doc, date) {
  const values = leaves.map(startOf);
  const orig = asArray(doc.starts);
  let si = pairIndex(map, 'starts');
  const unchanged = orig.length === values.length && values.every((v, i) => eqNum(orig[i], v))
    && leaves.every((l, i) => l.origin === i);
  if (si < 0 && values.some((v) => v !== null)) {
    insertPairAfter(map, -1, `starts: [${values.map((v) => formatScalar(v, { inFlow: true })).join(', ')}]\n`);
    si = map.items.length - 1;
  } else if (si >= 0 && !unchanged) {
    const pair = map.items[si];
    if (pair.value?.type === 'flow-collection') {
      pair.value = raw(`[${values.map((v) => formatScalar(v, { inFlow: true })).join(', ')}]`, pair.value.end.slice(1));
    } else if (pair.value?.type === 'block-seq') {
      const { indent, units, tail } = seqUnits(pair);
      const used = new Set();
      const texts = leaves.map((l, k) => {
        const v = values[k];
        if (l.origin == null || !units[l.origin] || used.has(l.origin)) {
          return reindent(`- ${formatScalar(v)}  # ${v === null ? 'added' : 'hand-set'} ${date} (Content Segments)\n`, indent);
        }
        used.add(l.origin);
        editScalarItem(units[l.origin].item, v, orig[l.origin], date);
        return unitText(units[l.origin], indent);
      });
      if (texts.length) setSeq(pair, texts, tail, indent);
      else replacePair(map, si, 'starts: []\n', 0);
    } else throw unsupported('starts is neither a one-line nor a block list');
  }
  // The last leaf's end is the recording's end of music. An untimed last leaf (a part the
  // recording leaves out) carries no end, so the file's own musicEndsAt stays as it is.
  const last = leaves[leaves.length - 1];
  const end = last && typeof last.end === 'number' ? round(last.end) : null;
  const mi = pairIndex(map, 'musicEndsAt');
  if (last && last.start !== null && !eqNum(doc.musicEndsAt, end)) {
    if (mi >= 0 && end !== null) setScalar(map.items[mi].value, end);
    else if (mi >= 0) removePair(map, mi);
    else if (end !== null) insertPairAfter(map, si, `musicEndsAt: ${end}\n`);
  }
  return pairIndex(map, 'starts');
}

/** Set a kept block-list number in place; a changed one gets ` · hand-set <date>` on its comment. */
function editScalarItem(item, value, orig, date) {
  if (eqNum(orig, value)) return;
  const v = item.value;
  if (v && v.type !== 'block-map' && v.type !== 'block-seq' && v.type !== 'flow-collection' && value !== null) setScalar(v, value);
  else item.value = raw(formatScalar(value), asArray(v?.end));
  const end = item.value.end ?? [];
  const comment = end.find((t) => t.type === 'comment');
  if (comment) {
    if (!comment.source.includes(`hand-set ${date}`)) comment.source += ` · hand-set ${date}`;
  } else {
    const nl = end.findIndex((t) => t.type === 'newline');
    end.splice(nl < 0 ? end.length : nl, 0, { type: 'space', source: '  ' }, { type: 'comment', source: `# hand-set ${date}` });
  }
}

/**
 * `performers:` is positional with the segments, like `starts`: a kept segment keeps its own entry,
 * a new one (a split or an added piece) repeats the entry of the segment before it, a removed one
 * takes its entry with it. Left alone when the segments did not move.
 */
function writePerformers(map, leaves, doc) {
  const orig = doc.performers;
  if (!Array.isArray(orig)) return;
  if (leaves.length === orig.length && leaves.every((l, i) => l.origin === i)) return;
  const pi = pairIndex(map, 'performers');
  const pair = map.items[pi];
  const pick = [];
  leaves.forEach((l, k) => { pick.push(l.origin != null && l.origin < orig.length ? { from: l.origin } : { copy: k ? pick[k - 1] : null }); });
  const valueOf = (p) => (p?.from != null ? orig[p.from] : p?.copy ? valueOf(p.copy) : '');
  if (pair.value?.type === 'flow-collection') {
    pair.value = raw(`[${pick.map((p) => formatScalar(valueOf(p), { inFlow: true })).join(', ')}]`, pair.value.end.slice(1));
    return;
  }
  if (pair.value?.type !== 'block-seq') throw unsupported('performers is neither a one-line nor a block list');
  const { indent, units, tail } = seqUnits(pair);
  const used = new Set();
  const texts = pick.map((p) => {
    if (p.from != null && units[p.from] && !used.has(p.from)) { used.add(p.from); return unitText(units[p.from], indent); }
    return reindent(`- ${formatScalar(valueOf(p))}\n`, indent);
  });
  if (texts.length) setSeq(pair, texts, tail, indent);
  else replacePair(map, pi, 'performers: []\n', 0);
}

const fmtSpan = (s) => (s ? `[${round(s[0])}, ${round(s[1])}]` : 'null');
const newSpan = (s, date) => `- ${fmtSpan(s)}  # ${s ? 'hand-set' : 'added'} ${date} (Content Segments)\n`;

/** Set a kept span item's values in place; a changed one gets ` · hand-set <date>` on its comment. */
export function editSpan(item, span, orig, date) {
  const o = spanOrNull(orig);
  if (eqSpan(span, o)) return;
  const v = item.value;
  if (span && o && v?.type === 'flow-collection' && v.items.length === 2) {
    v.items.forEach((it, i) => { if (round(o[i]) !== round(span[i])) setScalar(it.value, round(span[i]), { inFlow: true }); });
  } else {
    const end = v?.type === 'flow-collection' ? v.end.slice(1) : asArray(v?.end);
    item.value = raw(fmtSpan(span), end);
  }
  const end = item.value.end ?? [];
  const comment = end.find((t) => t.type === 'comment');
  if (comment) {
    if (!comment.source.includes(`hand-set ${date}`)) comment.source += ` · hand-set ${date}`;
  } else {
    const nl = end.findIndex((t) => t.type === 'newline');
    end.splice(nl < 0 ? end.length : nl, 0, { type: 'space', source: '  ' }, { type: 'comment', source: `# hand-set ${date}` });
  }
}

// ---- work -----------------------------------------------------------------

/** Original work items, keyed by origin (segments) and id (groups), with their numbering style. */
export function collectWork(map, work, m0) {
  const segs = [];
  const groups = new Map();
  const offsets = [];
  const takeList = (pair, js, parentIndent) => {
    const su = seqUnits(pair);
    if (su.units.length !== js.length || !js.every(isPlainObject)) throw unsupported('a list holds entries that are not maps');
    offsets.push(su.indent - parentIndent);
    return su;
  };
  const takeSegs = (m, key, js, parentIndent) => {
    if (!asArray(js).length) return;
    const su = takeList(m.items[pairIndex(m, key)], js, parentIndent);
    js.forEach((s, j) => segs.push({ unit: su.units[j], indent: su.indent, js: s, pos: j }));
  };
  const walk = (m, js, prefix, parentIndent) => {
    if (!asArray(js).length) return;
    const su = takeList(m.items[pairIndex(m, 'groups')], js, parentIndent);
    js.forEach((g, i) => {
      const id = prefix ? `${prefix}.${i}` : `g${i}`;
      const gm = su.units[i].item.value;
      if (gm?.type !== 'block-map') throw unsupported('a group is not a block map');
      groups.set(id, { unit: su.units[i], indent: su.indent, map: gm, js: g });
      takeSegs(gm, 'segments', asArray(g.segments), gm.indent);
      walk(gm, asArray(g.groups), id, gm.indent);
    });
  };
  if (m0.shape === 'flat') takeSegs(map, m0.listKey, asArray(work[m0.listKey]), 0);
  else walk(map, asArray(work.groups), '', 0);
  const hasN = segs.some((s) => 'n' in s.js);
  let mode = 'keep';
  if (!segs.length || segs.every((s, k) => s.js.n === k + 1)) mode = 'global';
  else if (!hasN) mode = 'none';
  else if (segs.every((s) => s.js.n === s.pos + 1)) mode = 'list';
  return { segs, groups, mode, offset: offsets[0] ?? 2 };
}

/** Set one field of a reused map to `value` (null/'' removes it), adding it after its natural neighbour. */
export function setField(m, key, value, orig) {
  const want = value === '' ? null : value ?? null;
  if (isDeepStrictEqual(want, orig === '' ? null : orig ?? null)) return;
  const i = pairIndex(m, key);
  if (m.type === 'flow-collection' && i >= 0 && want !== null) { setScalar(m.items[i].value, want, { inFlow: true }); return; }
  if (m.type !== 'block-map') throw unsupported(`cannot change ${key} in a one-line entry`);
  if (want === null) { if (i >= 0) removePair(m, i); return; }
  if (i >= 0) { setScalar(m.items[i].value, want); return; }
  const order = [...SEG_FIELDS];
  const before = order.slice(0, order.indexOf(key)).map((k) => pairIndex(m, k)).filter((x) => x >= 0);
  insertPairAfter(m, before.length ? Math.max(...before) : 0, `${' '.repeat(m.indent)}${key}: ${formatScalar(want)}\n`);
}

export function buildWork(text, model, m0, work) {
  const { tokens, map } = parseCst(text);
  const { segs, groups, mode, offset } = collectWork(map, work, m0);
  const nOf = new Map(leavesOf(model.root).map((l, k) => [l, k + 1]));
  // A new segment names itself the way most of its work's segments do (label in classical works).
  const keyCount = new Map();
  segs.forEach((g) => { const k = nameKeyOf(g.js); keyCount.set(k, (keyCount.get(k) ?? 0) + 1); });
  const defaultNameKey = [...keyCount].sort((a, b) => b[1] - a[1])[0]?.[0] || 'name';
  const used = new Set();

  const segText = (leaf, indent, pos) => {
    const n = mode === 'global' ? nOf.get(leaf) : mode === 'list' ? pos + 1 : null;
    const it = leaf.origin != null && !used.has(`s${leaf.origin}`) ? segs[leaf.origin] : null;
    if (!it) {
      const lines = [n != null && `n: ${n}`, `${leaf.nameKey || defaultNameKey}: ${formatScalar(leaf.name)}`,
        leaf.kind && `kind: ${formatScalar(leaf.kind)}`, leaf.song && `song: ${formatScalar(leaf.song)}`].filter(Boolean);
      return reindent(`- ${lines.join('\n  ')}\n`, indent);
    }
    used.add(`s${leaf.origin}`);
    const m = it.unit.item.value;
    if (n != null && 'n' in it.js) setField(m, 'n', n, it.js.n);
    const key = leaf.nameKey || nameKeyOf(it.js);
    setField(m, key, leaf.name, str(it.js[key]));
    setField(m, 'kind', leaf.kind, str(it.js.kind) || null);
    setField(m, 'song', leaf.song, str(it.js.song) || null);
    return reindent(unitText(it.unit, it.indent), indent - it.indent);
  };

  /** Write `key:` in map `m` as a block list built by `make(indent)`; an empty list removes the pair. */
  const writeList = (m, key, count, make) => {
    const i = pairIndex(m, key);
    const pair = m.items[i];
    const isSeq = pair?.value?.type === 'block-seq';
    if (!count) { if (i >= 0 && isSeq) removePair(m, i); return; }
    const indent = isSeq ? pair.value.indent : m.indent + offset;
    const texts = make(indent);
    if (isSeq) setSeq(pair, texts, seqUnits(pair).tail, indent);
    else if (i >= 0) replacePair(m, i, seqPairText(key, m.indent, texts), m.indent);
    else insertPairAfter(m, -1, seqPairText(key, m.indent, texts));
  };

  const groupText = (node, indent) => {
    const own = node.children.filter((c) => c.type === 'segment');
    const subs = node.children.filter((c) => c.type === 'group');
    const it = groups.get(node.id);
    if (!it || used.has(node.id)) {
      const head = [`kind: ${formatScalar(node.kind || 'section')}`, node.title && `title: ${formatScalar(node.title)}`];
      let body = `- ${head.filter(Boolean).join('\n  ')}\n`;
      if (own.length) body += seqPairText('segments', 2, own.map((l, j) => segText(l, 2 + offset, j)));
      if (subs.length) body += seqPairText('groups', 2, subs.map((g) => groupText(g, 2 + offset)));
      return reindent(body, indent);
    }
    used.add(node.id);
    setField(it.map, 'title', node.title || null, str(it.js.title) || null);
    writeList(it.map, 'segments', own.length, (ind) => own.map((l, j) => segText(l, ind, j)));
    writeList(it.map, 'groups', subs.length, (ind) => subs.map((g) => groupText(g, ind)));
    return reindent(unitText(it.unit, it.indent), indent - it.indent);
  };

  const hasGroup = model.root.some((n) => n.type === 'group');
  if (m0.shape === 'flat' && !hasGroup) {
    writeList(map, m0.listKey, model.root.length, (ind) => model.root.map((l, j) => segText(l, ind, j)));
  } else {
    const roots = wrapLoose(model.root);
    if (m0.shape === 'flat') {
      if (pairIndex(map, 'groups') >= 0) throw unsupported('the work has both a segment list and groups');
      replacePair(map, pairIndex(map, m0.listKey), seqPairText('groups', 0,
        roots.map((g) => groupText(g, offset))), 0);
    } else writeList(map, 'groups', roots.length, (ind) => roots.map((g) => groupText(g, ind)));
  }
  for (const [id, g] of groups) {
    if (!used.has(id) && Object.keys(omit(g.js, GROUP_OWN)).length) {
      throw fail(400, 'invalid', 'A removed group carries other notes', { errors: [{ id, code: 'group-has-notes', message: 'This group has notes of its own; ungroup it in the file.' }] });
    }
  }
  return { text: stringifyAll(tokens), segs, groups };
}

/** In a groups-shape work, runs of root-level segments live in an untitled section. */
export const wrapLoose = (root) => root.reduce((out, n) => {
  if (n.type === 'group') out.push(n);
  else if (out.at(-1)?.loose) out.at(-1).children.push(n);
  else out.push({ type: 'group', id: null, title: '', kind: 'section', children: [n], loose: true });
  return out;
}, []);

// ---- verification ---------------------------------------------------------

/** Comments that leave with removed span items, segments or groups (read from a fresh parse), counted: text -> how many. */
export function droppedComments({ sidecarIn, workIn, work, m0, model }) {
  const keptLeaves = new Set(leavesOf(model.root).map((l) => l.origin).filter((o) => o != null));
  const keptGroups = new Set();
  const walk = (nodes) => asArray(nodes).forEach((n) => { if (n.type === 'group') { keptGroups.add(n.id); walk(n.children); } });
  walk(model.root);
  const out = new Map();
  const add = (unit, indent) => commentsIn(unitText(unit, indent)).forEach((c) => out.set(c, (out.get(c) ?? 0) + 1));
  const { map } = parseCst(sidecarIn);
  for (const key of ['spans', 'starts', 'performers']) {
    const si = pairIndex(map, key);
    if (si >= 0 && map.items[si].value?.type === 'block-seq') {
      const su = seqUnits(map.items[si]);
      su.units.forEach((u, o) => { if (!keptLeaves.has(o)) add(u, su.indent); });
    }
  }
  const c = collectWork(parseCst(workIn).map, work, m0);
  c.segs.forEach((s, o) => { if (!keptLeaves.has(o)) add(s.unit, s.indent); });
  for (const [id, g] of c.groups) if (!keptGroups.has(id)) add(g.unit, g.indent);
  return out;
}

/**
 * Comments of `before` with no place in `after`, counted as a multiset: each text must appear in
 * `after` as often as in `before`, less the copies `dropped` (text -> count) says left with removed
 * items. A kept comment may come back with ` · hand-set <date>` appended (editSpan). Exact copies are
 * matched first, so an appended one never takes the place of a comment that was already that text.
 */
export function lostComments(before, after, dropped = new Map()) {
  const need = new Map();
  for (const c of before) need.set(c, (need.get(c) ?? 0) + 1);
  for (const [c, k] of dropped) if (need.has(c)) need.set(c, Math.max(0, need.get(c) - k));
  const pool = new Map();
  for (const n of after) pool.set(n, (pool.get(n) ?? 0) + 1);
  const take = (n, want) => { const k = Math.min(pool.get(n) ?? 0, want); if (k) pool.set(n, pool.get(n) - k); return k; };
  for (const [c, k] of need) need.set(c, k - take(c, k));
  const lost = [];
  for (const [c, k] of need) {
    let left = k;
    for (const n of pool.keys()) { if (!left) break; if (n.startsWith(`${c} · `)) left -= take(n, left); }
    for (let i = 0; i < left; i += 1) lost.push(c);
  }
  return lost;
}

/** Re-read both outputs and refuse the save unless they say exactly what the model says, and nothing else moved. */
export function verify({ sidecarIn, sidecarOut, workIn, workOut, doc, work, model, m0, built }) {
  const docOut = YAML.parse(sidecarOut);
  const workJs = YAML.parse(workOut);
  const out = toEditModel({ doc: docOut, work: workJs });
  const want = leavesOf(model.root);
  const got = leavesOf(out.root);
  const problems = [];
  if (out.readOnly) problems.push(`result is read-only: ${out.readOnly}`);
  if (got.length !== want.length) problems.push(`leaf count ${got.length} != ${want.length}`);
  const flat = flattenWorkSegments(workJs);
  want.forEach((l, k) => {
    const g = got[k] ?? {};
    const exp = { name: l.name, kind: l.kind || null, song: l.song || null, conf: confOf(l) };
    const act = { name: g.name, kind: g.kind, song: g.song, conf: g.confidence };
    if (!isDeepStrictEqual(exp, act) || !eqSpan(timed(l), timed(g))) problems.push(`segment ${k + 1} reads back differently`);
    const orig = l.origin != null ? built.segs[l.origin]?.js : null;
    if (orig && !isDeepStrictEqual(omit(flat[k], SEG_FIELDS), omit(orig, SEG_FIELDS))) problems.push(`segment ${k + 1} lost other keys`);
  });
  const grouped = !(m0.shape === 'flat' && !model.root.some((n) => n.type === 'group'));
  const shape = (nodes) => asArray(nodes).filter((n) => n.type === 'group').map((n) => [n.title, shape(n.children)]);
  if (grouped && !isDeepStrictEqual(shape(out.root), shape(wrapLoose(model.root)))) problems.push('groups read back differently');
  const OWN = ['title', 'segments', 'groups'];
  const walkG = (nodes, js) => asArray(nodes).filter((n) => n.type === 'group').forEach((n, i) => {
    const orig = built.groups.get(n.id)?.js;
    if (orig && !isDeepStrictEqual(omit(asArray(js)[i], OWN), omit(orig, OWN))) problems.push(`group ${n.title} lost other keys`);
    walkG(n.children, asArray(js)[i]?.groups);
  });
  if (grouped) walkG(wrapLoose(model.root), workJs.groups);
  const TIMING = ['spans', 'confidence', 'starts', 'musicEndsAt', 'performers'];
  if (m0.timing === 'starts' && Array.isArray(doc.performers)) {
    const perf = asArray(docOut.performers);
    if (perf.length !== want.length) problems.push(`performers ${perf.length} != ${want.length}`);
    want.forEach((l, k) => { if (l.origin != null && !isDeepStrictEqual(perf[k], doc.performers[l.origin])) problems.push(`performer ${k + 1} moved`); });
  }
  if (!isDeepStrictEqual(omit(docOut, TIMING), omit(doc, TIMING))) problems.push('other sidecar keys changed');
  const LISTS = [m0.listKey, 'groups'];
  if (!isDeepStrictEqual(omit(workJs, LISTS), omit(work, LISTS))) problems.push('other work keys changed');
  const dropped = droppedComments({ sidecarIn, workIn, work, m0, model });
  for (const [before, after] of [[sidecarIn, sidecarOut], [workIn, workOut]]) {
    const lost = lostComments(commentsIn(before), commentsIn(after), dropped);
    if (lost.length) problems.push(`a comment would be lost: ${lost[0]}`);
  }
  if (problems.length) throw fail(500, 'verify-failed', `Save refused, the result did not check out: ${problems.join('; ')}`, { problems });
}

/**
 * The texts a save would write, verified. Throws a coded error (400
 * `unsupported`/`invalid`, 500 `verify-failed`) instead of returning anything unsafe.
 * @returns {{ sidecarOut: string, workOut: string }}
 */
export function planSave({ sidecarText, doc, workText, work, model, m0, date }) {
  const eol = (t) => (t.endsWith('\n') ? t : `${t}\n`);
  const trim = (orig, t) => (orig.endsWith('\n') ? t : t.replace(/\n$/, ''));
  const leaves = leavesOf(model.root);
  const sidecarOut = trim(sidecarText, buildSidecar(eol(sidecarText), leaves, doc, date, m0.timing));
  const built = buildWork(eol(workText), model, m0, work);
  const workOut = trim(workText, built.text);
  verify({ sidecarIn: sidecarText, sidecarOut, workIn: workText, workOut, doc, work, model, m0, built });
  return { sidecarOut, workOut };
}
