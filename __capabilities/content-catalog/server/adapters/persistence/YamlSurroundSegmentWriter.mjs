import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { isDeepStrictEqual } from 'util';
import YAML from 'yaml';
import { buildContainedPath, listYamlFiles, loadYamlSafe, resolveYamlPath } from '#system/utils/FileIO.mjs';
import { flattenWorkSegments, resolveWorkPath } from './YamlSurroundSegmentReader.mjs';
import { toEditModel, leavesOf, validateModel } from '../../domain/services/segmentEdit.mjs';
import {
  parseCst, stringifyAll, pairIndex, seqUnits, unitText, setSeq, reindent, seqPairText,
  replacePair, insertPairAfter, removePair, formatScalar, setScalar, commentsIn, raw, unsupported,
} from './yamlCstEdit.mjs';

/**
 * Saves a Content Segments edit back to a surround sidecar and its work file,
 * keeping every comment and every untouched byte (see yamlCstEdit.mjs).
 *
 * Safety, in order: versions (sha256 of the bytes at load) must still match;
 * the model must validate and the file must not be read-only; a structural
 * edit is refused while another sidecar shares the work; the new texts are
 * re-parsed and checked against the model, the untouched keys and the
 * original comments before anything is written; both originals are backed
 * up; temps (`.<file>.segments-tmp`) are renamed sidecar first, and a failed
 * work rename puts the sidecar's original bytes back.
 */

const asArray = (v) => (Array.isArray(v) ? v : []);
const isPlainObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const isReserved = (rel) => rel.split(/[\\/]/).some((part) => part.startsWith('_'));
const sha = (text) => crypto.createHash('sha256').update(text).digest('hex');
const fail = (status, code, message, extra = {}) => Object.assign(new Error(message), { status, code, ...extra });
const str = (v) => (typeof v === 'string' ? v : '');
const round = (v) => Number(v.toFixed(3));
const timed = (l) => (typeof l.start === 'number' && typeof l.end === 'number' ? [l.start, l.end] : null);
/** Times compare and write at millisecond precision, so float noise from the editor never reads as an edit. */
const eqSpan = (a, b) => (!a && !b) || (!!a && !!b && round(a[0]) === round(b[0]) && round(a[1]) === round(b[1]));
const spanOrNull = (v) => (Array.isArray(v) ? v : null);
const confOf = (l) => (l.handSet && !l.confidenceSet ? 'verified' : l.confidence || null);
const omit = (o, keys) => Object.fromEntries(Object.entries(isPlainObject(o) ? o : {}).filter(([k]) => !keys.includes(k)));
const pad = (n) => String(n).padStart(2, '0');
const dayOf = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const SEG_FIELDS = ['n', 'name', 'kind', 'song'];
const GROUP_OWN = ['kind', 'title', 'segments', 'groups'];

/** Same list, ignoring trailing nulls the original never wrote. */
const sameList = (orig, next) => orig.length <= next.length
  && next.every((v, i) => isDeepStrictEqual(orig[i] ?? null, v));

/** Shape signature: leaves by origin, groups by id; any new node makes it differ. */
const structureOf = (nodes) => JSON.stringify(asArray(nodes).map((n) => (n.type === 'group'
  ? { g: n.id, c: JSON.parse(structureOf(n.children)) } : n.origin ?? '+')));

// ---- sidecar --------------------------------------------------------------

function buildSidecar(text, leaves, doc, date) {
  const { tokens, map } = parseCst(text);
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
  const conf = leaves.map(confOf);
  const origConf = asArray(doc.confidence);
  const ci = pairIndex(map, 'confidence');
  const flow = `[${conf.map((c) => formatScalar(c, { inFlow: true })).join(', ')}]`;
  if (ci < 0 && conf.some(Boolean)) insertPairAfter(map, si, `confidence: ${flow}\n`);
  else if (ci >= 0 && !sameList(origConf, conf)) {
    const value = map.items[ci].value;
    if (value?.type === 'flow-collection') map.items[ci].value = raw(flow, value.end.slice(1));
    else if (value?.type === 'block-seq') throw unsupported('confidence is not a one-line list');
    else replacePair(map, ci, `confidence: ${flow}\n`, 0);
  }
  return stringifyAll(tokens);
}

const fmtSpan = (s) => (s ? `[${round(s[0])}, ${round(s[1])}]` : 'null');
const newSpan = (s, date) => `- ${fmtSpan(s)}  # ${s ? 'hand-set' : 'added'} ${date} (Content Segments)\n`;

/** Set a kept span item's values in place; a changed one gets ` · hand-set <date>` on its comment. */
function editSpan(item, span, orig, date) {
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
function collectWork(map, work, m0) {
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
function setField(m, key, value, orig) {
  const want = value === '' ? null : value ?? null;
  if (isDeepStrictEqual(want, orig === '' ? null : orig ?? null)) return;
  const i = pairIndex(m, key);
  if (m.type === 'flow-collection' && i >= 0 && want !== null) { setScalar(m.items[i].value, want, { inFlow: true }); return; }
  if (m.type !== 'block-map') throw unsupported(`cannot change ${key} in a one-line entry`);
  if (want === null) { if (i >= 0) removePair(m, i); return; }
  if (i >= 0) { setScalar(m.items[i].value, want); return; }
  const order = [...SEG_FIELDS, 'title'];
  const before = order.slice(0, order.indexOf(key)).map((k) => pairIndex(m, k)).filter((x) => x >= 0);
  insertPairAfter(m, before.length ? Math.max(...before) : 0, `${' '.repeat(m.indent)}${key}: ${formatScalar(want)}\n`);
}

function buildWork(text, model, m0, work) {
  const { tokens, map } = parseCst(text);
  const { segs, groups, mode, offset } = collectWork(map, work, m0);
  const nOf = new Map(leavesOf(model.root).map((l, k) => [l, k + 1]));
  const used = new Set();

  const segText = (leaf, indent, pos) => {
    const n = mode === 'global' ? nOf.get(leaf) : mode === 'list' ? pos + 1 : null;
    const it = leaf.origin != null && !used.has(`s${leaf.origin}`) ? segs[leaf.origin] : null;
    if (!it) {
      const lines = [n != null && `n: ${n}`, `name: ${formatScalar(leaf.name)}`,
        leaf.kind && `kind: ${formatScalar(leaf.kind)}`, leaf.song && `song: ${formatScalar(leaf.song)}`].filter(Boolean);
      return reindent(`- ${lines.join('\n  ')}\n`, indent);
    }
    used.add(`s${leaf.origin}`);
    const m = it.unit.item.value;
    if (n != null && 'n' in it.js) setField(m, 'n', n, it.js.n);
    setField(m, 'name', leaf.name, str(it.js.name));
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
const wrapLoose = (root) => root.reduce((out, n) => {
  if (n.type === 'group') out.push(n);
  else if (out.at(-1)?.loose) out.at(-1).children.push(n);
  else out.push({ type: 'group', id: null, title: '', kind: 'section', children: [n], loose: true });
  return out;
}, []);

// ---- verification ---------------------------------------------------------

/** Comments that leave with removed span items, segments or groups (read from a fresh parse). */
function droppedComments({ sidecarIn, workIn, work, m0, model }) {
  const keptLeaves = new Set(leavesOf(model.root).map((l) => l.origin).filter((o) => o != null));
  const keptGroups = new Set();
  const walk = (nodes) => asArray(nodes).forEach((n) => { if (n.type === 'group') { keptGroups.add(n.id); walk(n.children); } });
  walk(model.root);
  const out = new Set();
  const add = (unit, indent) => commentsIn(unitText(unit, indent)).forEach((c) => out.add(c));
  const { map } = parseCst(sidecarIn);
  const si = pairIndex(map, 'spans');
  if (si >= 0 && map.items[si].value?.type === 'block-seq') {
    const su = seqUnits(map.items[si]);
    su.units.forEach((u, o) => { if (!keptLeaves.has(o)) add(u, su.indent); });
  }
  const c = collectWork(parseCst(workIn).map, work, m0);
  c.segs.forEach((s, o) => { if (!keptLeaves.has(o)) add(s.unit, s.indent); });
  for (const [id, g] of c.groups) if (!keptGroups.has(id)) add(g.unit, g.indent);
  return out;
}

/** Re-read both outputs and refuse the save unless they say exactly what the model says, and nothing else moved. */
function verify({ sidecarIn, sidecarOut, workIn, workOut, doc, work, model, m0, built }) {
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
  const TIMING = ['spans', 'confidence'];
  if (!isDeepStrictEqual(omit(docOut, TIMING), omit(doc, TIMING))) problems.push('other sidecar keys changed');
  const LISTS = [m0.listKey, 'groups'];
  if (!isDeepStrictEqual(omit(workJs, LISTS), omit(work, LISTS))) problems.push('other work keys changed');
  const dropped = droppedComments({ sidecarIn, workIn, work, m0, model });
  for (const [before, after] of [[sidecarIn, sidecarOut], [workIn, workOut]]) {
    const now = commentsIn(after);
    const lost = commentsIn(before).filter((c) => !dropped.has(c) && !now.some((n) => n.startsWith(c)));
    if (lost.length) problems.push(`a comment would be lost: ${lost[0]}`);
  }
  if (problems.length) throw fail(500, 'verify-failed', `Save refused, the result did not check out: ${problems.join('; ')}`, { problems });
}

// ---- adapter --------------------------------------------------------------

export class YamlSurroundSegmentWriter {
  #rootDir; #libraryDir; #backupDir; #clock; #logger; #fsp;

  /**
   * @param {Object} options
   * @param {string} options.rootDir - Sidecar tree (data/content/surround)
   * @param {string} options.libraryDir - Work tree (data/content/library)
   * @param {string} options.backupDir - Dated backups of both originals (pruned after 30 days)
   * @param {() => Date} [options.clock]
   * @param {Object} [options.logger]
   * @param {Object} [options.fsp] - fs.promises stand-in (tests inject failures)
   */
  constructor({ rootDir, libraryDir, backupDir, clock = () => new Date(), logger = null, fsp = fs.promises }) {
    this.#rootDir = path.resolve(rootDir);
    this.#libraryDir = path.resolve(libraryDir);
    this.#backupDir = path.resolve(backupDir);
    this.#clock = clock;
    this.#logger = logger;
    this.#fsp = fsp;
  }

  /** Every sidecar with a `work:` (and parts), as `{ rel, folder, file, doc }`. */
  #sidecars() {
    return listYamlFiles(this.#rootDir, { recursive: true })
      .filter((rel) => !isReserved(rel))
      .map((rel) => ({ rel, doc: loadYamlSafe(path.join(this.#rootDir, rel)) }))
      .filter(({ doc }) => isPlainObject(doc))
      .map(({ rel, doc }) => ({ rel, doc, folder: path.posix.dirname(rel), file: path.posix.basename(rel) }));
  }

  #libraryRoot(folder) {
    return buildContainedPath(this.#libraryDir, folder.split('/')[0]);
  }

  async listFolders() {
    const byFolder = new Map();
    for (const { folder, file, doc } of this.#sidecars()) {
      if (typeof doc.work !== 'string' || folder === '.') continue;
      const workPath = resolveWorkPath(this.#libraryRoot(folder), doc.work);
      const work = workPath ? loadYamlSafe(workPath) : null;
      const model = toEditModel({ doc, work });
      const confidence = { verified: 0, derived: 0, guessed: 0, other: 0 };
      asArray(doc.confidence).forEach((c) => { confidence[c in confidence && c !== 'other' ? c : 'other'] += 1; });
      if (!byFolder.has(folder)) byFolder.set(folder, []);
      byFolder.get(folder).push({
        file, title: titleOf(doc, work), contentId: String(doc.match?.contentId ?? ''),
        segments: leavesOf(model.root).length, confidence, readOnly: work ? model.readOnly : 'work missing',
      });
    }
    return [...byFolder].sort(([a], [b]) => a.localeCompare(b))
      .map(([folder, recordings]) => ({ folder, recordings: recordings.sort((a, b) => a.file.localeCompare(b.file)) }));
  }

  /** Resolve and read both files; every request path stays inside its tree. */
  async #open(folder, file) {
    const notFound = () => fail(404, 'not-found', 'No such recording');
    if (typeof folder !== 'string' || typeof file !== 'string' || isReserved(`${folder}/${file}`)) throw notFound();
    const dir = buildContainedPath(this.#rootDir, folder);
    const base = dir && buildContainedPath(dir, file.replace(/\.(yml|yaml)$/, ''));
    const sidecarPath = base && resolveYamlPath(base);
    if (!sidecarPath) throw notFound();
    const rel = path.relative(this.#rootDir, base).split(path.sep).join('/');
    if (isReserved(rel)) throw notFound();
    const sidecarText = await this.#fsp.readFile(sidecarPath, 'utf8');
    const doc = YAML.parse(sidecarText);
    if (!isPlainObject(doc) || typeof doc.work !== 'string') throw notFound();
    const workPath = resolveWorkPath(this.#libraryRoot(rel), doc.work);
    if (!workPath) throw fail(404, 'work-missing', `Work ${doc.work} not found`);
    const workText = await this.#fsp.readFile(workPath, 'utf8');
    const work = YAML.parse(workText);
    return { rel, sidecarPath, sidecarText, doc, workPath, workText, work: isPlainObject(work) ? work : {} };
  }

  #snapshot(f) {
    const sidecars = this.#sidecars();
    const domain = f.rel.split('/')[0];
    const work = f.doc.work.trim();
    const sharedBy = sidecars.filter(({ rel, doc }) => rel.replace(/\.(yml|yaml)$/, '') !== f.rel && rel.split('/')[0] === domain
      && (doc.work?.trim?.() === work || asArray(doc.parts).some((p) => p?.work?.trim?.() === work)))
      .map(({ rel }) => rel.replace(/\.(yml|yaml)$/, '')).sort();
    const kinds = new Set();
    const folder = path.posix.dirname(f.rel);
    for (const { doc, folder: other } of sidecars) {
      if (other !== folder || typeof doc.work !== 'string') continue;
      const p = resolveWorkPath(this.#libraryRoot(f.rel), doc.work);
      for (const s of flattenWorkSegments(p ? loadYamlSafe(p) : null)) if (typeof s.kind === 'string' && s.kind) kinds.add(s.kind);
    }
    return {
      model: toEditModel({ doc: f.doc, work: f.work }), contentId: String(f.doc.match?.contentId ?? ''),
      title: titleOf(f.doc, f.work), kinds: [...kinds].sort(),
      versions: { sidecar: sha(f.sidecarText), work: sha(f.workText) }, sharedBy,
    };
  }

  async load(folder, file) {
    return this.#snapshot(await this.#open(folder, file));
  }

  async save(folder, file, { versions, model } = {}) {
    const f = await this.#open(folder, file);
    const current = this.#snapshot(f);
    if (versions?.sidecar !== current.versions.sidecar || versions?.work !== current.versions.work) {
      throw fail(409, 'changed', 'The files changed since they were loaded', { current });
    }
    const m0 = current.model;
    const next = { ...model, shape: m0.shape, listKey: m0.listKey, readOnly: m0.readOnly, root: asArray(model?.root) };
    const result = validateModel(next, { kinds: current.kinds });
    const leaves = leavesOf(next.root);
    const total = leavesOf(m0.root).length;
    const origins = leaves.map((l) => l.origin).filter((o) => o != null);
    if (origins.some((o) => !Number.isInteger(o) || o < 0 || o >= total) || new Set(origins).size !== origins.length) {
      result.errors.push({ id: null, code: 'bad-origin', message: 'The edit refers to segments that are not in the file.' });
    }
    if (result.errors.length) throw fail(400, 'invalid', 'The edit does not validate', { errors: result.errors });
    if (current.sharedBy.length && structureOf(next.root) !== structureOf(m0.root)) {
      throw fail(409, 'shared-work', 'Another recording uses this work', { sharedBy: current.sharedBy });
    }
    const date = dayOf(this.#clock());
    const eol = (t) => (t.endsWith('\n') ? t : `${t}\n`);
    const trim = (orig, t) => (orig.endsWith('\n') ? t : t.replace(/\n$/, ''));
    const sidecarOut = trim(f.sidecarText, buildSidecar(eol(f.sidecarText), leaves, f.doc, date));
    const built = buildWork(eol(f.workText), next, m0, f.work);
    const workOut = trim(f.workText, built.text);
    verify({ sidecarIn: f.sidecarText, sidecarOut, workIn: f.workText, workOut, doc: f.doc, work: f.work, model: next, m0, built });
    try {
      await this.#write(f, sidecarOut, workOut);
    } catch (err) {
      if (err.code === 'changed' && !err.current) err.current = await this.load(folder, file);
      throw err;
    }
    this.#logger?.info?.('content-segments.saved', {
      sidecar: f.rel, segments: leaves.length, workChanged: workOut !== f.workText, structural: structureOf(next.root) !== structureOf(m0.root),
    });
    return this.load(folder, file);
  }

  async #write(f, sidecarOut, workOut) {
    const fsp = this.#fsp;
    const now = this.#clock();
    const day = dayOf(now);
    const dir = path.join(this.#backupDir, day);
    const stamp = `${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}-${String(now.getMilliseconds()).padStart(3, '0')}`;
    const flat = (root, p) => [path.basename(root), ...path.relative(root, p).split(path.sep)].join('__');
    await fsp.mkdir(dir, { recursive: true });
    await fsp.writeFile(path.join(dir, `${stamp}-${flat(this.#rootDir, f.sidecarPath)}.bak`), f.sidecarText);
    await fsp.writeFile(path.join(dir, `${stamp}-${flat(this.#libraryDir, f.workPath)}.bak`), f.workText);
    const tmpOf = (p) => path.join(path.dirname(p), `.${path.basename(p)}.segments-tmp`);
    const workChanged = workOut !== f.workText;
    const temps = [[f.sidecarPath, sidecarOut], ...(workChanged ? [[f.workPath, workOut]] : [])];
    const cleanup = () => Promise.all(temps.map(([p]) => fsp.rm(tmpOf(p), { force: true })));
    try {
      for (const [p, text] of temps) {
        const { mode } = await fsp.stat(p);
        await fsp.writeFile(tmpOf(p), text, { mode });
      }
      const [s, w] = [await fsp.readFile(f.sidecarPath, 'utf8'), await fsp.readFile(f.workPath, 'utf8')];
      if (s !== f.sidecarText || w !== f.workText) throw fail(409, 'changed', 'The files changed during the save', { current: null });
      await fsp.rename(tmpOf(f.sidecarPath), f.sidecarPath);
      if (workChanged) {
        try {
          await fsp.rename(tmpOf(f.workPath), f.workPath);
        } catch (err) {
          await fsp.writeFile(tmpOf(f.sidecarPath), f.sidecarText);
          await fsp.rename(tmpOf(f.sidecarPath), f.sidecarPath);
          this.#logger?.error?.('content-segments.save.rolled-back', { sidecar: f.rel, error: err.message });
          throw err;
        }
      }
    } finally {
      await cleanup();
    }
    await this.#prune(day);
  }

  /** Drop dated backup folders older than 30 days. */
  async #prune(today) {
    const cutoff = new Date(`${today}T00:00:00`).getTime() - 30 * 86400000;
    const names = await this.#fsp.readdir(this.#backupDir).catch(() => []);
    for (const name of names) {
      if (/^\d{4}-\d{2}-\d{2}$/.test(name) && new Date(`${name}T00:00:00`).getTime() < cutoff) {
        await this.#fsp.rm(path.join(this.#backupDir, name), { recursive: true, force: true });
      }
    }
  }
}

const titleOf = (doc, work) => (isPlainObject(doc?.piece) && doc.piece.title) || work?.title || doc?.match?.title || '';

export { buildSidecar, buildWork };
export default YamlSurroundSegmentWriter;
