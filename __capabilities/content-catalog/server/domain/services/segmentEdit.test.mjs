import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import YAML from 'yaml';
import { toEditModel, leavesOf, validateModel } from './segmentEdit.mjs';
import { flattenWorkSegments } from '../../adapters/persistence/YamlSurroundSegmentReader.mjs';

const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../../../shared/contracts/content-segments/__fixtures__');
const load = (f) => YAML.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
const doc = load('1995.sidecar.yml');
const work = load('1995.work.yml');

describe('toEditModel', () => {
  const model = toEditModel({ doc, work });
  it('loads 5 groups and 11 leaves', () => {
    expect(model.shape).toBe('groups');
    expect(model.readOnly).toBeNull();
    expect(model.root).toHaveLength(5);
    expect(model.root[0].id).toBe('g0');
    expect(leavesOf(model.root)).toHaveLength(11);
  });
  it('s7 carries name, times and confidence', () => {
    const s7 = leavesOf(model.root).find((l) => l.id === 's7');
    expect(s7).toMatchObject({ name: 'Lippai; Upon the Mountains', start: 1403.1, end: 1722.9, confidence: 'guessed', confidenceSet: false, handSet: false });
  });
  it('leaf order equals the reader order', () => {
    expect(leavesOf(model.root).map((l) => l.name)).toEqual(flattenWorkSegments(work).map((s) => s.name));
  });
  it('the fixture validates', () => {
    expect(validateModel(model, { duration: 2400, kinds: ['song'] }).ok).toBe(true);
  });
  it('matches the committed model fixture', () => {
    expect(model).toEqual(JSON.parse(fs.readFileSync(path.join(dir, '1995.model.json'), 'utf8')));
  });
  it('10 spans for 11 segments is read-only', () => {
    const short = { ...doc, spans: doc.spans.slice(0, 10) };
    expect(toEditModel({ doc: short, work }).readOnly).toBe('10 times for 11 segments');
  });
  it('a null span gives an untimed leaf', () => {
    const spans = doc.spans.map((s, i) => (i === 2 ? null : s));
    const m = toEditModel({ doc: { ...doc, spans }, work });
    expect(leavesOf(m.root)[2]).toMatchObject({ start: null, end: null });
    expect(validateModel(m, { kinds: ['song'] }).errors).toEqual([]);
  });
  it('a starts-timed sidecar is editable: each piece ends where the next starts, the last at musicEndsAt', () => {
    const m = toEditModel({ doc: load('preludes.sidecar.yml'), work: load('preludes.work.yml') });
    expect(m.readOnly).toBeNull();
    expect(m.timing).toBe('starts');
    const ls = leavesOf(m.root);
    expect(ls).toHaveLength(24);
    expect(ls[0]).toMatchObject({ start: 0, end: 47, nameKey: 'label', name: 'In C major - Agitato' });
    expect(ls[23]).toMatchObject({ start: 2284, end: 2434 });
    expect(validateModel(m).errors.filter((e) => e.code !== 'kind-unknown')).toEqual([]);
  });
  it('a null start is an untimed piece, and leaves the piece before it without an end', () => {
    const m = toEditModel({ doc: load('shrew.sidecar.yml'), work: load('shrew.work.yml') });
    expect(m.readOnly).toBeNull();
    const ls = leavesOf(m.root);
    expect(ls[0]).toMatchObject({ start: null, end: null });
    expect(ls[1]).toMatchObject({ start: null, end: null });
    expect(ls[2]).toMatchObject({ start: 41, end: 653 });
    expect(ls.at(-1).end).toBeNull(); // no musicEndsAt
  });
  it('a starts list of the wrong length, or a bad entry, is read-only', () => {
    const doc2 = load('preludes.sidecar.yml');
    const work2 = load('preludes.work.yml');
    expect(toEditModel({ doc: { ...doc2, starts: doc2.starts.slice(1) }, work: work2 }).readOnly).toBe('23 starts for 24 segments');
    expect(toEditModel({ doc: { ...doc2, starts: [...doc2.starts.slice(0, 23), 'x'] }, work: work2 }).readOnly).toBe('malformed start at 24');
    expect(toEditModel({ doc: { ...doc2, musicEndsAt: 'end' }, work: work2 }).readOnly).toBe('malformed musicEndsAt');
    expect(toEditModel({ doc: { ...doc2, spans: [] }, work: work2 }).readOnly).toBe('both spans and starts');
  });
  it('a sidecar with no timing key is editable with untimed leaves', () => {
    const { spans, confidence, ...rest } = doc;
    const m = toEditModel({ doc: rest, work });
    expect(m.readOnly).toBeNull();
    expect(leavesOf(m.root).every((l) => l.start === null && l.end === null)).toBe(true);
  });
  it('a malformed span makes the model read-only at its 1-based position', () => {
    const at = (i, v) => toEditModel({ doc: { ...doc, spans: doc.spans.map((s, j) => (j === i ? v : s)) }, work }).readOnly;
    expect(at(2, [5])).toBe('malformed time at 3');
    expect(at(0, ['a', 1])).toBe('malformed time at 1');
    expect(at(4, [1, NaN])).toBe('malformed time at 5');
  });
  it('a confidence that is not a word makes the model read-only (a save would turn it into null)', () => {
    const at = (i, v) => toEditModel({ doc: { ...doc, confidence: doc.confidence.map((c, j) => (j === i ? v : c)) }, work }).readOnly;
    expect(at(3, 0.8)).toBe('malformed confidence at 4');
    expect(at(0, { level: 'high' })).toBe('malformed confidence at 1');
    expect(at(1, null)).toBeNull();
    expect(toEditModel({ doc: { ...doc, confidence: 'verified' }, work }).readOnly).toBe('malformed confidence at 1');
  });
  it('inline parts and parts/scenes works are read-only', () => {
    expect(toEditModel({ doc: { ...doc, parts: ['plex:1'] }, work }).readOnly).toBe('inline parts');
    expect(toEditModel({ doc, work: { parts: [{ scenes: [{ segments: [{ name: 'x' }] }] }] } }).readOnly).toBe('parts/scenes work');
  });
  it('flat works give flat shape with origin ids', () => {
    const m = toEditModel({ doc: { spans: [[0, 1], [2, 3]] }, work: { chapters: [{ name: 'a' }, { name: 'b' }] } });
    expect(m).toMatchObject({ shape: 'flat', listKey: 'chapters', readOnly: null });
    expect(m.root.map((n) => n.id)).toEqual(['s0', 's1']);
  });
});
