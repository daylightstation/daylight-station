import YAML, { Parser, CST } from 'yaml';

/**
 * Token-level YAML edits that keep every byte the edit does not touch.
 *
 * `YAML.parseDocument(...).toString()` re-flows wrapped scalars and moves
 * comments, so the hand-annotated surround files are edited on the `yaml`
 * package's CST instead: `Parser` + `CST.stringify` round-trip byte for byte.
 * Only the scalar tokens being changed are re-set, and sequences are rebuilt
 * from whole item tokens (each with its own comment lines), re-indented when
 * an item moves to a deeper or shallower list. A sequence or pair that is
 * rebuilt is spliced back as a `raw` token: CST.stringify writes any token
 * it does not know as `source` + `end`, which is all a rebuilt piece needs.
 */

export const unsupported = (message) => Object.assign(new Error(message), { status: 400, code: 'unsupported' });

/** A raw text token, written verbatim by CST.stringify. */
export const raw = (source, end = []) => ({ type: 'raw', source, end });

/**
 * @param {string} text
 * @returns {{ tokens: Object[], doc: Object, map: Object }} the single document's top-level block map
 */
export function parseCst(text) {
  const parsed = YAML.parseAllDocuments(text);
  if (parsed.length !== 1 || parsed[0].errors.length) throw unsupported('not a single, well-formed YAML document');
  const tokens = [...new Parser().parse(text)];
  const doc = tokens.find((t) => t.type === 'document');
  if (doc?.value?.type !== 'block-map') throw unsupported('top level is not a block map');
  return { tokens, doc, map: doc.value };
}

export const stringifyAll = (tokens) => tokens.map((t) => CST.stringify(t)).join('');

const keyOf = (item) => (item?.key ? CST.resolveAsScalar(item.key)?.value ?? null : null);

/** Index of the pair with this plain key in a map token, or -1. */
export const pairIndex = (map, key) => (map?.items ?? []).findIndex((it) => keyOf(it) === key);

const isTail = (item) => !item.value && !item.start.some((t) => t.type === 'seq-item-ind');

/** Leading spaces on the last line of a pair's separator: the indent the parent supplies to item 0. */
const leadOf = (pair) => {
  const text = (pair?.sep ?? []).map((t) => t.source).join('');
  const m = /(?:^|\n)( *)$/.exec(text);
  return m ? m[1] : '';
};

/**
 * Whole-item units of a block sequence that is a pair's value. Each unit's
 * `item` is the live token (edit it, then call unitText); `tail` holds the
 * comment/blank lines after the last item, which stay at the end.
 * @returns {{ indent: number, units: Array<{ item: Object, first: boolean }>, tail: string }}
 */
export function seqUnits(pair) {
  const seq = pair.value;
  if (seq?.type !== 'block-seq') throw unsupported('expected a block sequence');
  const lead = leadOf(pair);
  if (lead.length !== seq.indent) throw unsupported('sequence does not start on its own line');
  const units = [];
  let tail = '';
  seq.items.forEach((item, i) => {
    if (isTail(item)) tail += CST.stringify(item);
    else units.push({ item, first: i === 0 });
  });
  return { indent: seq.indent, units, tail };
}

/**
 * A unit as text with every line at its real column (item 0's first-line
 * indent lives in the parent's separator, so it is added back here).
 */
export const unitText = ({ item, first }, indent) => (first ? ' '.repeat(indent) : '') + CST.stringify(item);

/** Shift every non-blank line by `delta` columns (negative removes up to that many leading spaces). */
export function reindent(text, delta) {
  if (!delta) return text;
  return text.split('\n').map((line) => {
    if (!line.trim()) return line;
    if (delta > 0) return ' '.repeat(delta) + line;
    const have = /^ */.exec(line)[0].length;
    return line.slice(Math.min(have, -delta));
  }).join('\n');
}

/**
 * Join unit texts (each already at the target `indent`) into a sequence and
 * splice it in as the pair's value. The first unit loses its leading blank
 * lines and first-line indent, which the pair's separator already supplies.
 */
export function setSeq(pair, texts, tail, indent) {
  const pad = ' '.repeat(indent);
  let body = texts.join('') + tail;
  body = body.replace(/^(?:[ \t]*\n)+/, '');
  body = body.startsWith(pad) ? body.slice(indent) : body.replace(/^ */, '');
  pair.value = raw(body);
}

/** Text for a new `key:` pair holding a block sequence of unit texts, at `keyIndent`. */
export const seqPairText = (key, keyIndent, texts) => `${' '.repeat(keyIndent)}${key}:\n${texts.join('')}`;

/**
 * Replace a pair (keeping its leading comment lines) with pair text written at
 * `keyIndent` columns.
 */
export function replacePair(map, index, text, keyIndent) {
  const old = map.items[index];
  const body = text.startsWith(' '.repeat(keyIndent)) ? text.slice(keyIndent) : text;
  map.items[index] = { start: old.start, value: raw(body) };
}

/** Insert pair text (already at its column) after item `index` (-1 = at the end). */
export function insertPairAfter(map, index, text) {
  const at = index < 0 ? map.items.length : index + 1;
  if (at === 0) throw unsupported('cannot insert before the first pair');
  map.items.splice(at, 0, { start: [], value: raw(text) });
}

/** Remove a pair; the next pair takes over the first position's indent from the parent. */
export function removePair(map, index) {
  map.items.splice(index, 1);
  const next = map.items[index];
  if (index === 0 && next && next.start[0]?.type === 'space') next.start = next.start.slice(1);
}

const PLAIN_UNSAFE = /^[\s\-?:,[\]{}#&*!|>'"%@`]|[\n\r\t]|: |:$| #|\s$/;

/**
 * Scalar source for a value: plain when it reads back as the same string (and
 * stays inside a flow collection when `inFlow`), else double-quoted.
 */
export function formatScalar(value, { inFlow = false } = {}) {
  if (value === null || value === undefined) return 'null';
  if (typeof value === 'number') return String(value);
  const s = String(value);
  if (s && !PLAIN_UNSAFE.test(s) && !(inFlow && /[,[\]{}]/.test(s))) {
    try { if (YAML.parse(`k: ${s}`)?.k === s) return s; } catch { /* quote it */ }
  }
  return JSON.stringify(s);
}

const QUOTED = { 'single-quoted-scalar': 'QUOTE_SINGLE', 'double-quoted-scalar': 'QUOTE_DOUBLE' };

/**
 * Set a scalar token's value in place (its trailing comment stays). Keeps the
 * token's quote style; a plain token stays plain only while that is safe.
 * @returns {boolean} whether the token changed
 */
export function setScalar(token, value, { inFlow = false } = {}) {
  if (!token || !['scalar', ...Object.keys(QUOTED)].includes(token.type)) throw unsupported('value is not a simple scalar');
  if (CST.resolveAsScalar(token)?.value === String(value)) return false;
  const src = formatScalar(value, { inFlow });
  const type = QUOTED[token.type] ?? (src.startsWith('"') ? 'QUOTE_DOUBLE' : 'PLAIN');
  CST.setScalarValue(token, String(value), { type, inFlow });
  return true;
}

/** Every comment's source in a YAML text (for the comment-conservation check). */
export function commentsIn(text) {
  const out = [];
  for (const token of new Parser().parse(text)) {
    const walk = (t) => {
      if (!t || typeof t !== 'object') return;
      if (Array.isArray(t)) { t.forEach(walk); return; }
      if (t.type === 'comment') out.push(t.source);
      for (const k of ['start', 'sep', 'end', 'items', 'props']) if (t[k]) walk(t[k]);
      for (const k of ['key', 'value']) if (t[k]) walk(t[k]);
    };
    walk(token);
  }
  return out;
}
