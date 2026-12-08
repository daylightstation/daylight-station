import { SEGMENT_KEYS, leavesOf, validateModel } from '#shared/contracts/content-segments/editModel.mjs';

export { leavesOf, validateModel };

const asArray = (v) => (Array.isArray(v) ? v : []);
const isPlainObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const str = (v) => (typeof v === 'string' ? v : '');

/**
 * Load a parsed sidecar + work into the editable tree (see editModel.mjs).
 * Segment ids are `s<origin>` (reader-order index); group ids are `g<i>` /
 * `g<i>.<j>`. `handSet` and `confidenceSet` start false: the editor flips them.
 * @param {{ doc: Object, work: Object }} input - already-parsed YAML
 * @returns {import('../../../../../shared/contracts/content-segments/editModel.mjs').EditModel}
 */
export function toEditModel({ doc, work }) {
  const spans = asArray(doc?.spans);
  const confidence = asArray(doc?.confidence);
  let origin = 0;
  const leaf = (s) => {
    const i = origin++;
    const span = spans[i];
    const timed = Array.isArray(span) && typeof span[0] === 'number' && typeof span[1] === 'number';
    return {
      type: 'segment', id: `s${i}`, origin: i, name: str(s.name), kind: str(s.kind) || null,
      song: str(s.song) || null,
      start: timed ? span[0] : null, end: timed ? span[1] : null,
      confidence: str(confidence[i]) || null, handSet: false, confidenceSet: false,
    };
  };

  let shape = 'groups';
  let listKey = 'groups';
  let root = [];
  const w = isPlainObject(work) ? work : {};
  const flatKey = SEGMENT_KEYS.find((k) => asArray(w[k]).some(isPlainObject));
  if (flatKey) {
    shape = 'flat';
    listKey = flatKey;
    root = asArray(w[flatKey]).filter(isPlainObject).map(leaf);
  } else {
    const walk = (groups, prefix) => {
      const out = [];
      asArray(groups).forEach((g, i) => {
        if (!isPlainObject(g)) return;
        const id = prefix ? `${prefix}.${i}` : `g${i}`;
        const own = asArray(g.segments).filter(isPlainObject).map(leaf);
        out.push({ type: 'group', id, title: str(g.title), kind: str(g.kind) || null, children: [...own, ...walk(g.groups, id)] });
      });
      return out;
    };
    root = walk(w.groups, '');
  }

  const leaves = leavesOf(root).length;
  const isTime = (v) => typeof v === 'number' && Number.isFinite(v);
  const malformed = spans.findIndex((e) => e !== null && e !== undefined
    && !(Array.isArray(e) && e.length === 2 && isTime(e[0]) && isTime(e[1])));
  // A confidence the editor cannot show (a number, a map) would be rewritten as null by a save.
  const badConfidence = doc?.confidence !== undefined && doc?.confidence !== null && !Array.isArray(doc.confidence)
    ? 0 : confidence.findIndex((c) => c !== null && c !== undefined && typeof c !== 'string');
  let readOnly = null;
  if (doc?.starts !== undefined || doc?.musicEndsAt !== undefined) readOnly = 'times stored as starts';
  else if (asArray(doc?.parts).length) readOnly = 'inline parts';
  else if (!root.length && asArray(w.parts).length) readOnly = 'parts/scenes work';
  else if (malformed >= 0) readOnly = `malformed time at ${malformed + 1}`;
  else if (badConfidence >= 0) readOnly = `malformed confidence at ${badConfidence + 1}`;
  else if (doc?.spans !== undefined && spans.length !== leaves) readOnly = `${spans.length} times for ${leaves} segments`;

  return { shape, listKey, readOnly, root };
}
