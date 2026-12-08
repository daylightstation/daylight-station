import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import YAML from 'yaml';
import { planSave } from './segmentFileEdit.mjs';
import { toEditModel, leavesOf } from '../../domain/services/segmentEdit.mjs';

const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../../../shared/contracts/content-segments/__fixtures__');
const text = (f) => fs.readFileSync(path.join(dir, f), 'utf8');
const DATE = '2026-12-08';

function open(name) {
  const sidecarText = text(`${name}.sidecar.yml`);
  const workText = text(`${name}.work.yml`);
  const doc = YAML.parse(sidecarText);
  const work = YAML.parse(workText);
  const m0 = toEditModel({ doc, work });
  const model = JSON.parse(JSON.stringify(m0));
  const save = () => planSave({ sidecarText, doc, workText, work, model, m0, date: DATE });
  const leaf = (k) => leavesOf(model.root)[k];
  return { sidecarText, workText, model, save, leaf };
}
const changedLines = (a, b) => {
  const x = a.split('\n'); const y = b.split('\n');
  return y.filter((line, i) => line !== x[i] && line !== '');
};
/** Put a new leaf right after leaf `k` in its own list (what a split does). */
function insertAfter(model, k, leaf) {
  const target = leavesOf(model.root)[k];
  const walk = (nodes) => {
    const i = nodes.indexOf(target);
    if (i >= 0) { nodes.splice(i + 1, 0, leaf); return true; }
    return nodes.some((n) => n.children && walk(n.children));
  };
  walk(model.root);
}
function removeLeaf(model, k) {
  const target = leavesOf(model.root)[k];
  const walk = (nodes) => {
    const i = nodes.indexOf(target);
    if (i >= 0) { nodes.splice(i, 1); return true; }
    return nodes.some((n) => n.children && walk(n.children));
  };
  walk(model.root);
}

describe('saving a starts-timed sidecar', () => {
  it.each(['preludes', 'shrew', 'nocturnes'])('%s: an unchanged model writes both files byte for byte', (name) => {
    const f = open(name);
    const { sidecarOut, workOut } = f.save();
    expect(sidecarOut).toBe(f.sidecarText);
    expect(workOut).toBe(f.workText);
  });

  it('moving an in point rewrites the one-line starts list and adds confidence; nothing else moves', () => {
    const f = open('preludes');
    Object.assign(f.leaf(1), { end: 181.5, handSet: true });
    Object.assign(f.leaf(2), { start: 181.5, handSet: true });
    const { sidecarOut, workOut } = f.save();
    expect(workOut).toBe(f.workText);
    const doc = YAML.parse(sidecarOut);
    expect(doc.starts.slice(0, 4)).toEqual([0, 47, 181.5, 246]);
    expect(doc.musicEndsAt).toBe(2434);
    expect(doc.confidence[1]).toBe('verified');
    expect(doc.confidence[2]).toBe('verified');
    expect(changedLines(f.sidecarText, sidecarOut).filter((l) => !l.startsWith('confidence:')))
      .toEqual([expect.stringMatching(/^starts: \[0, 47, 181\.5, 246, /)]);
  });

  it('the last piece\'s end is musicEndsAt', () => {
    const f = open('preludes');
    Object.assign(f.leaf(23), { end: 2440.25, handSet: true });
    expect(YAML.parse(f.save().sidecarOut).musicEndsAt).toBe(2440.25);
  });

  it('a commented block list keeps every line and comment; a moved start keeps its comment with the hand-set mark', () => {
    const f = open('shrew');
    Object.assign(f.leaf(1), {});
    Object.assign(f.leaf(2), { start: 42.5, handSet: true });
    const { sidecarOut } = f.save();
    const before = f.sidecarText.split('\n');
    const after = sidecarOut.split('\n');
    const changed = after.filter((l, i) => l !== before[i] && l !== '' && !l.startsWith('confidence:'));
    expect(changed).toEqual([`  - 42.5     # Act I, Scene 1 — "since for the great desire I had to see Fair Padua" (SRT cue 2, 00:00:41) · hand-set ${DATE}`]);
    const doc = YAML.parse(sidecarOut);
    expect(doc.starts.slice(0, 3)).toEqual([null, null, 42.5]);
    expect(doc.musicEndsAt).toBeUndefined();
  });

  it('a split adds a start and repeats the piece\'s performer; the new piece is named with the work\'s own key', () => {
    const f = open('nocturnes');
    const first = f.leaf(0);
    first.end = 100;
    insertAfter(f.model, 0, { type: 'segment', id: 'n1', origin: null, name: 'Encore', nameKey: null, kind: first.kind, song: null, start: 100, end: 347, confidence: 'verified', handSet: true, confidenceSet: false });
    const { sidecarOut, workOut } = f.save();
    const doc = YAML.parse(sidecarOut);
    expect(doc.starts.slice(0, 3)).toEqual([30, 100, 347]);
    expect(doc.performers.slice(0, 3)).toEqual(['Artemy Sokolovsky', 'Artemy Sokolovsky', 'Artemy Sokolovsky']);
    expect(doc.performers).toHaveLength(22);
    expect(doc.cues).toEqual(YAML.parse(f.sidecarText).cues);
    expect(workOut).toMatch(/label: Encore/);
    expect(workOut).not.toMatch(/\bname: Encore/);
  });

  it('a delete takes the piece\'s start and performer with it', () => {
    const f = open('nocturnes');
    removeLeaf(f.model, 3);
    f.leaf(2).end = f.leaf(3).start;
    const doc = YAML.parse(f.save().sidecarOut);
    expect(doc.starts).toHaveLength(20);
    expect(doc.starts.slice(2, 4)).toEqual([578, 1266]);
    expect(doc.performers).toHaveLength(20);
    expect(doc.performers[3]).toBe('Tiankai Yu');
  });
});
