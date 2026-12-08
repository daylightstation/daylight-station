import { SEGMENT_KEYS, leavesOf, validateModel } from '#shared/contracts/content-segments/editModel.mjs';

export { leavesOf, validateModel };

const asArray = (v) => (Array.isArray(v) ? v : []);
const isPlainObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const str = (v) => (typeof v === 'string' ? v : '');
/**
 * Which key holds a segment's name: `name` (the concerts), `label` (most classical and drama works)
 * or `title`. A save writes the name back to the same key.
 */
export const NAME_KEYS = ['name', 'label', 'title'];
export const nameKeyOf = (s) => NAME_KEYS.find((k) => typeof s?.[k] === 'string') || 'name';

/**
 * Load a parsed sidecar + work into the editable tree (see editModel.mjs).
 *
 * Two timing forms. `spans: [[start, end], ...]` times each segment on its own (`timing: 'spans'`).
 * `starts: [...]` (+ `musicEndsAt`) is the compact form of a work whose segments run end to end
 * (`timing: 'starts'`): segment i ends where segment i + 1 starts, the last at `musicEndsAt` (or
 * nowhere when it names none), exactly as the playback store's toSpans reads it. A `null` start is a
 * segment the recording leaves out (a scene cut from a production): untimed, and the segment
 * before it then has no end either.
 * Segment ids are `s<origin>` (reader-order index); group ids are `g<i>` /
 * `g<i>.<j>`. `handSet` and `confidenceSet` start false: the editor flips them.
 * @param {{ doc: Object, work: Object }} input - already-parsed YAML
 * @returns {import('../../../../../shared/contracts/content-segments/editModel.mjs').EditModel}
 */
export function toEditModel({ doc, work }) {
  const startsForm = doc?.spans === undefined && (doc?.starts !== undefined || doc?.musicEndsAt !== undefined);
  const starts = asArray(doc?.starts);
  const startAt = (i) => (typeof starts[i] === 'number' && Number.isFinite(starts[i]) ? starts[i] : null);
  const spans = startsForm ? [] : asArray(doc?.spans);
  const confidence = asArray(doc?.confidence);
  let origin = 0;
  const leaf = (s) => {
    const i = origin++;
    const span = startsForm ? [startAt(i), null] : spans[i];
    const timed = startsForm ? startAt(i) !== null : Array.isArray(span) && typeof span[0] === 'number' && typeof span[1] === 'number';
    return {
      type: 'segment', id: `s${i}`, origin: i, name: str(s[nameKeyOf(s)]), nameKey: nameKeyOf(s), kind: str(s.kind) || null,
      song: str(s.song) || null,
      start: timed ? span[0] : null, end: timed && !startsForm ? span[1] : null,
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
  if (startsForm) {
    // Each start's end is the next start, the last one's `musicEndsAt` (toSpans in the playback store).
    const ends = Number.isFinite(doc?.musicEndsAt) ? doc.musicEndsAt : null;
    leavesOf(root).forEach((l, k, all) => {
      if (l.start === null) return;
      l.end = k + 1 < leaves ? (all[k + 1].start ?? null) : ends;
    });
  }
  const isTime = (v) => typeof v === 'number' && Number.isFinite(v);
  const malformed = spans.findIndex((e) => e !== null && e !== undefined
    && !(Array.isArray(e) && e.length === 2 && isTime(e[0]) && isTime(e[1])));
  // A confidence the editor cannot show (a number, a map) would be rewritten as null by a save.
  const badConfidence = doc?.confidence !== undefined && doc?.confidence !== null && !Array.isArray(doc.confidence)
    ? 0 : confidence.findIndex((c) => c !== null && c !== undefined && typeof c !== 'string');
  let readOnly = null;
  const badStart = startsForm
    ? (doc?.starts !== undefined && !Array.isArray(doc.starts) ? 0 : starts.findIndex((v) => v !== null && v !== undefined && !(typeof v === 'number' && Number.isFinite(v) && v >= 0)))
    : -1;
  const badEnd = startsForm && doc?.musicEndsAt !== undefined && doc.musicEndsAt !== null && !(typeof doc.musicEndsAt === 'number' && Number.isFinite(doc.musicEndsAt));
  if (doc?.spans !== undefined && doc?.starts !== undefined) readOnly = 'both spans and starts';
  else if (asArray(doc?.parts).length) readOnly = 'inline parts';
  else if (!root.length && asArray(w.parts).length) readOnly = 'parts/scenes work';
  else if (malformed >= 0) readOnly = `malformed time at ${malformed + 1}`;
  else if (badStart >= 0) readOnly = `malformed start at ${badStart + 1}`;
  else if (badEnd) readOnly = 'malformed musicEndsAt';
  else if (startsForm && doc?.starts !== undefined && starts.length !== leaves) readOnly = `${starts.length} starts for ${leaves} segments`;
  else if (badConfidence >= 0) readOnly = `malformed confidence at ${badConfidence + 1}`;
  else if (doc?.spans !== undefined && spans.length !== leaves) readOnly = `${spans.length} times for ${leaves} segments`;

  return { shape, listKey, timing: startsForm ? 'starts' : 'spans', readOnly, root };
}
