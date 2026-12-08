import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import YAML from 'yaml';
import { planSave, buildSidecar, wrapLoose, structureOf, lostComments } from './segmentFileEdit.mjs';
import { toEditModel, leavesOf } from '../../domain/services/segmentEdit.mjs';

const FIX = path.resolve(__dirname, '../../../../../shared/contracts/content-segments/__fixtures__');
const SIDECAR = fs.readFileSync(path.join(FIX, '1995.sidecar.yml'), 'utf8');
const WORK = fs.readFileSync(path.join(FIX, '1995.work.yml'), 'utf8');
const doc = YAML.parse(SIDECAR);
const work = YAML.parse(WORK);
const fresh = () => toEditModel({ doc, work });
const plan = (model) => planSave({ sidecarText: SIDECAR, doc, workText: WORK, work, model, m0: fresh(), date: '2026-12-07' });

describe('segmentFileEdit', () => {
  it('plans byte-identical texts for an unchanged model', () => {
    expect(plan(fresh())).toEqual({ sidecarOut: SIDECAR, workOut: WORK });
  });

  it('keeps a file without a trailing newline without one', () => {
    const text = SIDECAR.replace(/\n$/, '');
    expect(buildSidecar(`${text}\n`, leavesOf(fresh().root), doc, '2026-12-07')).toBe(SIDECAR);
    const out = planSave({ sidecarText: text, doc, workText: WORK, work, model: fresh(), m0: fresh(), date: '2026-12-07' });
    expect(out.sidecarOut).toBe(text);
  });

  it('rounds new times to hundredths and leaves float noise alone', () => {
    const model = fresh();
    leavesOf(model.root)[0].end = 164.30000000001;
    leavesOf(model.root)[1].end = 397.254;
    const { sidecarOut } = plan(model);
    expect(sidecarOut).toContain('  - [0.0, 164.3]  # 1 O Come');
    expect(sidecarOut).toContain('[168.6, 397.25]');
  });

  it('refuses a result that would drop a comment', () => {
    const workText = WORK.replace('song: joy-to-the-world\n', 'song: joy-to-the-world  # check\n');
    const model = fresh();
    leavesOf(model.root)[2].song = null;
    expect(() => planSave({ sidecarText: SIDECAR, doc, workText, work: YAML.parse(workText), model, m0: fresh(), date: '2026-12-07' }))
      .toThrow(expect.objectContaining({ status: 500, code: 'verify-failed' }));
  });

  it('counts comments: one of two identical comments going missing is still a loss', () => {
    const workText = WORK.replace('song: joy-to-the-world\n', 'song: joy-to-the-world  # check\n')
      .replace('song: carol-of-the-birds\n', 'song: carol-of-the-birds  # check\n');
    const m0 = toEditModel({ doc, work: YAML.parse(workText) });
    const go = (edit) => { const model = toEditModel({ doc, work: YAML.parse(workText) }); edit(model); return () => planSave({ sidecarText: SIDECAR, doc, workText, work: YAML.parse(workText), model, m0, date: '2026-12-07' }); };
    expect(go((m) => { leavesOf(m.root)[2].song = null; })).toThrow(expect.objectContaining({ code: 'verify-failed', message: expect.stringContaining('# check') }));
    // Deleting the segment that carries one of them takes that copy with it.
    expect(go((m) => { const g = m.root.find((n) => n.children.some((c) => c.id === 's3')); g.children = g.children.filter((c) => c.id !== 's3'); })).not.toThrow();
  });

  it('lostComments matches a multiset, exact copies before hand-set ones', () => {
    expect(lostComments(['# a', '# a'], ['# a'])).toEqual(['# a']);
    expect(lostComments(['# a', '# a'], ['# a', '# a · hand-set 2026-12-07'])).toEqual([]);
    expect(lostComments(['# a', '# a · hand-set 2026-12-01'], ['# a · hand-set 2026-12-01'])).toEqual(['# a']);
    expect(lostComments(['# a', '# a'], ['# a'], new Map([['# a', 1]]))).toEqual([]);
    expect(lostComments(['# a'], ['# ab'])).toEqual(['# a']);
  });

  it('wraps loose root segments and signs structure by origin and id', () => {
    const s = (origin) => ({ type: 'segment', origin });
    const g = { type: 'group', id: 'g0', children: [s(2)] };
    expect(wrapLoose([s(0), s(1), g]).map((n) => n.children.length)).toEqual([2, 1]);
    expect(structureOf([s(0), g])).not.toBe(structureOf([s(0), { ...g, children: [s(2), s(null)] }]));
  });
});
