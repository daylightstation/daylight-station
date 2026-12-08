import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import YAML from 'yaml';
import { YamlSurroundSegmentWriter } from './YamlSurroundSegmentWriter.mjs';
import { YamlSurroundSegmentReader } from './YamlSurroundSegmentReader.mjs';
import { YamlSurroundStore } from '../../../../playback/server/adapters/surround/YamlSurroundStore.mjs';
import { leavesOf } from '../../domain/services/segmentEdit.mjs';

const FIX = path.resolve(__dirname, '../../../../../shared/contracts/content-segments/__fixtures__');
const FOLDER = 'christmas/tabernacle';
const FILE = '1995-christmas-with-the-tabernacle-choir';
const PAST = new Date('2020-01-01T00:00:00Z');

let tmp; let rootDir; let libraryDir; let backupDir; let sidecarPath; let workPath;

const writer = (extra = {}) => new YamlSurroundSegmentWriter({
  rootDir, libraryDir, backupDir, clock: () => new Date(2026, 11, 7, 12, 0, 0), ...extra,
});
const read = (p) => fs.readFileSync(p, 'utf8');
const ageFiles = (...files) => files.forEach((f) => fs.utimesSync(f, PAST, PAST));
const leaf = (model, id) => leavesOf(model.root).find((l) => l.id === id);
const findGroup = (nodes, title) => nodes.find((n) => n.type === 'group' && n.title === title);
const save = (w, loaded, model = loaded.model) => w.save(FOLDER, FILE, { versions: loaded.versions, model });
const rejection = async (promise) => { try { await promise; } catch (e) { return e; } throw new Error('expected a rejection'); };
const filesUnder = (dir) => (fs.existsSync(dir)
  ? fs.readdirSync(dir, { recursive: true }).map((f) => path.join(dir, f)).filter((f) => fs.statSync(f).isFile())
  : []);

function place(workRel = `tabernacle/${FILE}.yml`) {
  sidecarPath = path.join(rootDir, FOLDER, `${FILE}.yml`);
  workPath = path.join(libraryDir, 'christmas', workRel);
  fs.mkdirSync(path.dirname(sidecarPath), { recursive: true });
  fs.mkdirSync(path.dirname(workPath), { recursive: true });
  fs.copyFileSync(path.join(FIX, '1995.sidecar.yml'), sidecarPath);
  fs.copyFileSync(path.join(FIX, '1995.work.yml'), workPath);
}

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'segment-writer-'));
  rootDir = path.join(tmp, 'surround');
  libraryDir = path.join(tmp, 'library');
  backupDir = path.join(rootDir, '_backups', 'segments');
  place();
});
afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

describe('YamlSurroundSegmentWriter', () => {
  it('lists folders with their recordings', async () => {
    const folders = await writer().listFolders();
    expect(folders).toEqual([{
      folder: FOLDER,
      recordings: [{
        file: FILE, title: 'Christmas with the Mormon Tabernacle Choir', contentId: 'plex:457910', segments: 11,
        confidence: { verified: 0, derived: 5, guessed: 6, other: 0 }, readOnly: null,
      }],
    }]);
  });

  it('loads the edit model with versions, kinds and no sharers', async () => {
    const loaded = await writer().load(FOLDER, FILE);
    expect(loaded.contentId).toBe('plex:457910');
    expect(leavesOf(loaded.model.root)).toHaveLength(11);
    expect(loaded.kinds).toEqual(['instrumental', 'introduction', 'narration', 'reading', 'song', 'speech']);
    expect(loaded.versions.sidecar).toMatch(/^[0-9a-f]{64}$/);
    expect(loaded.sharedBy).toEqual([]);
  });

  it('saves an unchanged model byte for byte', async () => {
    const [s0, w0] = [read(sidecarPath), read(workPath)];
    const w = writer();
    await save(w, await w.load(FOLDER, FILE));
    expect(read(sidecarPath)).toBe(s0);
    expect(read(workPath)).toBe(w0);
    expect(fs.readdirSync(path.dirname(sidecarPath)).filter((f) => f.includes('segments-tmp'))).toEqual([]);
  });

  it('changes exactly the span line and the confidence line when one time moves', async () => {
    const [s0, w0] = [read(sidecarPath), read(workPath)];
    const w = writer();
    const loaded = await w.load(FOLDER, FILE);
    Object.assign(leaf(loaded.model, 's1'), { end: 397.25, handSet: true });
    await save(w, loaded);
    const before = s0.split('\n');
    const after = read(sidecarPath).split('\n');
    expect(after).toHaveLength(before.length);
    const changed = after.map((line, i) => (line === before[i] ? null : i)).filter((i) => i !== null);
    expect(changed).toHaveLength(2);
    expect(after[changed[0]]).toBe('  - [168.6, 397.25]  # 2 O Little Town of Bethlehem: ch2 candidate only; lyrics unreadable; dips 2:48 and 6:39 · hand-set 2026-12-07');
    expect(after[changed[1]]).toBe('confidence: [guessed, verified, derived, guessed, derived, derived, derived, guessed, derived, guessed, guessed]');
    expect(read(workPath)).toBe(w0);
  });

  it('inserts a new segment into its group, renumbering n, with a hand-set comment', async () => {
    const w = writer();
    const loaded = await w.load(FOLDER, FILE);
    const opening = findGroup(loaded.model.root, 'Opening');
    opening.children.push({
      type: 'segment', id: 'n1', origin: null, name: 'Fanfare: Brass', kind: 'song', song: null,
      start: 571.2, end: 574, confidence: null, handSet: true, confidenceSet: false,
    });
    await save(w, loaded);
    const sidecar = read(sidecarPath);
    const doc = YAML.parse(sidecar);
    expect(doc.spans).toHaveLength(12);
    expect(doc.spans[3]).toEqual([571.2, 574]);
    expect(doc.confidence).toHaveLength(12);
    expect(doc.confidence[3]).toBe('verified');
    expect(sidecar).toContain('  - [571.2, 574]  # hand-set 2026-12-07 (Content Segments)\n');
    const work = YAML.parse(read(workPath));
    expect(work.groups[0].segments[3]).toEqual({ n: 4, name: 'Fanfare: Brass', kind: 'song' });
    expect(work.groups[1].segments[0]).toMatchObject({ n: 5, name: 'Carol of the Birds', performers: ['Choir'] });
    expect(work.groups[4].segments[1].n).toBe(12);
    const [recording] = new YamlSurroundSegmentReader({ rootDir, libraryDir }).read(FOLDER);
    expect(recording.segments.map((s) => s.name)).toEqual([
      'O Come, All Ye Faithful', 'O Little Town of Bethlehem', 'Joy to the World', 'Fanfare: Brass',
      'Carol of the Birds', 'Angels We Have Heard on High', 'O Tannenbaum', 'The First Nowell',
      'Lippai; Upon the Mountains', 'Jingle Bells', 'Silent Night', 'Hark! The Herald Angels Sing',
    ]);
    expect(read(workPath)).toContain('# Christmas with the Mormon Tabernacle Choir (1994).');
  });

  it('groups two segments into a new nested group that both readers accept', async () => {
    const w = writer();
    const loaded = await w.load(FOLDER, FILE);
    const finale = findGroup(loaded.model.root, 'Finale');
    finale.children = [{ type: 'group', id: 'n2', title: 'Encore', kind: 'section', children: finale.children }];
    const names = leavesOf(loaded.model.root).map((l) => l.name);
    await save(w, loaded);
    const work = YAML.parse(read(workPath));
    expect(work.groups[4]).toMatchObject({ title: 'Finale', groups: [{ kind: 'section', title: 'Encore' }] });
    expect(work.groups[4].segments).toBeUndefined();
    expect(work.groups[4].groups[0].segments.map((s) => s.performers)).toEqual([['Choir'], ['Choir', 'Brassworks', 'Organ']]);
    const [recording] = new YamlSurroundSegmentReader({ rootDir, libraryDir }).read(FOLDER);
    expect(recording.segments.map((s) => s.name)).toEqual(names);
    fs.mkdirSync(path.join(rootDir, '_surrounds'));
    fs.writeFileSync(path.join(rootDir, '_surrounds', 'christmas-hall.yml'),
      'id: christmas-hall\nregions:\n  bottom:\n    - { module: segment-map, height: 60 }\n');
    const logger = { info: vi.fn(), warn: vi.fn(), debug: vi.fn(), error: vi.fn() };
    const store = new YamlSurroundStore({ rootDir, libraryDir, logger });
    const hit = store.lookup('plex:457910', 'Christmas with the Mormon Tabernacle Choir');
    expect(hit?.segments).toHaveLength(11);
    expect(logger.warn.mock.calls.map((c) => c[0])).not.toContain('surround.spans.mismatch');
    expect(read(sidecarPath)).toBe(read(path.join(FIX, '1995.sidecar.yml')));
  });

  it('refuses a save when a file changed after load, writing nothing', async () => {
    const w = writer();
    const loaded = await w.load(FOLDER, FILE);
    fs.appendFileSync(workPath, '# touched\n');
    ageFiles(sidecarPath, workPath);
    const [m0, m1] = [fs.statSync(sidecarPath).mtimeMs, fs.statSync(workPath).mtimeMs];
    Object.assign(leaf(loaded.model, 's1'), { end: 397.25, handSet: true });
    const err = await rejection(save(w, loaded));
    expect(err).toMatchObject({ status: 409, code: 'changed' });
    expect(err.current.versions.work).not.toBe(loaded.versions.work);
    expect([fs.statSync(sidecarPath).mtimeMs, fs.statSync(workPath).mtimeMs]).toEqual([m0, m1]);
    expect(filesUnder(backupDir)).toEqual([]);
  });

  it('refuses structural edits to a shared work, allows timing edits', async () => {
    fs.copyFileSync(sidecarPath, path.join(rootDir, FOLDER, 'other-cut.yml'));
    fs.writeFileSync(path.join(rootDir, 'christmas', 'medley.yml'),
      `match:\n  contentId: plex:1\nparts:\n  - work: tabernacle/${FILE}\n`);
    const w = writer();
    const loaded = await w.load(FOLDER, FILE);
    expect(loaded.sharedBy).toEqual(['christmas/medley', 'christmas/tabernacle/other-cut']);
    const inserted = structuredClone(loaded.model);
    findGroup(inserted.root, 'Opening').children.push({
      type: 'segment', id: 'n1', origin: null, name: 'New', kind: 'song', song: null,
      start: null, end: null, confidence: null, handSet: false, confidenceSet: false,
    });
    const err = await rejection(save(w, loaded, inserted));
    expect(err).toMatchObject({ status: 409, code: 'shared-work', sharedBy: loaded.sharedBy });
    Object.assign(leaf(loaded.model, 's1'), { end: 397.25, handSet: true });
    await save(w, loaded);
    expect(YAML.parse(read(sidecarPath)).spans[1]).toEqual([168.6, 397.25]);
  });

  it('finds a work under a grouping folder and writes it in place', async () => {
    fs.rmSync(workPath);
    place(`extra/tabernacle/${FILE}.yml`);
    const w = writer();
    const loaded = await w.load(FOLDER, FILE);
    leaf(loaded.model, 's0').name = 'O Come, All Ye Faithful (Adeste Fideles)';
    await save(w, loaded);
    expect(YAML.parse(read(workPath)).groups[0].segments[0].name).toBe('O Come, All Ye Faithful (Adeste Fideles)');
    expect(fs.existsSync(path.join(libraryDir, 'christmas', 'tabernacle', `${FILE}.yml`))).toBe(false);
  });

  it('backs up both originals before writing', async () => {
    const [s0, w0] = [read(sidecarPath), read(workPath)];
    const w = writer();
    const loaded = await w.load(FOLDER, FILE);
    leaf(loaded.model, 's0').name = 'Adeste Fideles';
    await save(w, loaded);
    const backups = filesUnder(backupDir).map(read);
    expect(backups).toContain(s0);
    expect(backups).toContain(w0);
  });

  it('rewrites the sidecar on a rename-only change so its mtime advances', async () => {
    ageFiles(sidecarPath);
    const s0 = read(sidecarPath);
    const w = writer();
    const loaded = await w.load(FOLDER, FILE);
    leaf(loaded.model, 's0').name = 'Adeste Fideles';
    const out = await save(w, loaded);
    expect(read(sidecarPath)).toBe(s0);
    expect(fs.statSync(sidecarPath).mtimeMs).toBeGreaterThan(PAST.getTime());
    expect(leaf(out.model, 's0').name).toBe('Adeste Fideles');
    expect(out.versions.work).not.toBe(loaded.versions.work);
  });

  it('rejects invalid and read-only models with 400', async () => {
    const w = writer();
    const loaded = await w.load(FOLDER, FILE);
    const bad = structuredClone(loaded.model);
    leaf(bad, 's1').start = 100;
    expect(await rejection(save(w, loaded, bad))).toMatchObject({ status: 400, code: 'invalid' });
    fs.writeFileSync(sidecarPath, `${read(sidecarPath)}musicEndsAt: 2280\n`);
    const ro = await w.load(FOLDER, FILE);
    expect(ro.model.readOnly).toBe('times stored as starts');
    const err = await rejection(save(w, ro, { ...ro.model, readOnly: null }));
    expect(err).toMatchObject({ status: 400, code: 'invalid' });
    expect(err.errors[0].code).toBe('read-only');
  });

  it('refuses paths outside the sidecar tree', async () => {
    expect(await rejection(writer().load('../library/christmas', FILE))).toMatchObject({ status: 404 });
    expect(await rejection(writer().load(FOLDER, '../../../library/christmas/tabernacle/x'))).toMatchObject({ status: 404 });
  });

  it('restores the sidecar when the work rename fails', async () => {
    const s0 = read(sidecarPath);
    const failing = {
      ...fs.promises,
      rename: (from, to) => (to === workPath ? Promise.reject(new Error('EIO')) : fs.promises.rename(from, to)),
    };
    const w = writer({ fsp: failing });
    const loaded = await w.load(FOLDER, FILE);
    Object.assign(leaf(loaded.model, 's0'), { name: 'Adeste', end: 160, handSet: true });
    await expect(save(w, loaded)).rejects.toThrow('EIO');
    expect(read(sidecarPath)).toBe(s0);
    expect(fs.readdirSync(path.dirname(workPath)).filter((f) => f.includes('segments-tmp'))).toEqual([]);
  });

  it('creates spans and confidence for a sidecar that had no timing yet', async () => {
    const bare = read(sidecarPath).replace(/^# TIMING[\s\S]*$/m, '');
    fs.writeFileSync(sidecarPath, bare);
    const w = writer();
    const loaded = await w.load(FOLDER, FILE);
    await save(w, loaded);
    expect(read(sidecarPath)).toBe(bare);
    Object.assign(leaf(loaded.model, 's0'), { start: 0, end: 164.3, handSet: true });
    await save(w, await w.load(FOLDER, FILE), loaded.model);
    const doc = YAML.parse(read(sidecarPath));
    expect(doc.spans).toEqual([[0, 164.3], ...Array(10).fill(null)]);
    expect(doc.confidence).toEqual(['verified', ...Array(10).fill(null)]);
  });

  it('turns a flat work into groups when a group is added', async () => {
    const flat = read(workPath).replace(/^groups:[\s\S]*$/m, '')
      + YAML.stringify({ segments: YAML.parse(read(workPath)).groups.flatMap((g) => g.segments) });
    fs.writeFileSync(workPath, flat);
    const w = writer();
    const loaded = await w.load(FOLDER, FILE);
    expect(loaded.model.shape).toBe('flat');
    await save(w, loaded);
    expect(read(workPath)).toBe(flat);
    const kids = loaded.model.root.splice(9, 2);
    loaded.model.root.push({ type: 'group', id: 'n1', title: 'Finale', kind: 'section', children: kids });
    await save(w, await w.load(FOLDER, FILE), loaded.model);
    const work = YAML.parse(read(workPath));
    expect(work.segments).toBeUndefined();
    expect(work.groups.map((g) => [g.title, g.segments.length])).toEqual([[undefined, 9], ['Finale', 2]]);
    expect(work.groups[1].segments[1]).toMatchObject({ n: 11, name: 'Hark! The Herald Angels Sing', performers: ['Choir', 'Brassworks', 'Organ'] });
    expect(read(workPath)).toContain('# Christmas with the Mormon Tabernacle Choir (1994).');
  });

  it('ungroups a middle root group: its segments stay in place between the groups, and read back in order', async () => {
    const w = writer();
    const loaded = await w.load(FOLDER, FILE);
    const names = leavesOf(loaded.model.root).map((l) => l.name);
    const i = loaded.model.root.findIndex((n) => n.title === 'Carols');
    loaded.model.root.splice(i, 1, ...loaded.model.root[i].children);
    expect(leavesOf(loaded.model.root).map((l) => l.name)).toEqual(names);
    await save(w, loaded);
    const work = YAML.parse(read(workPath));
    expect(work.groups.map((g) => g.title ?? null)).toEqual(['Opening', null, 'Carols from Many Lands', 'Jingle Bells', 'Finale']);
    const [recording] = new YamlSurroundSegmentReader({ rootDir, libraryDir }).read(FOLDER);
    expect(recording.segments.map((s) => s.name)).toEqual(names);
    expect(recording.segments.map((s) => s.start)).toEqual(leavesOf(loaded.model.root).map((l) => l.start));
    expect(leavesOf((await w.load(FOLDER, FILE)).model.root).map((l) => l.name)).toEqual(names);
  });

  it('groups a middle run of a flat work: the runs either side become untitled sections, read back in order', async () => {
    fs.writeFileSync(workPath, read(workPath).replace(/^groups:[\s\S]*$/m, '')
      + YAML.stringify({ segments: YAML.parse(read(workPath)).groups.flatMap((g) => g.segments) }));
    const w = writer();
    const loaded = await w.load(FOLDER, FILE);
    const names = leavesOf(loaded.model.root).map((l) => l.name);
    const mid = loaded.model.root.splice(3, 2);
    loaded.model.root.splice(3, 0, { type: 'group', id: 'n1', title: 'Mid', kind: 'section', children: mid });
    await save(w, loaded);
    const work = YAML.parse(read(workPath));
    expect(work.groups.map((g) => [g.title ?? null, g.segments.length])).toEqual([[null, 3], ['Mid', 2], [null, 6]]);
    const [recording] = new YamlSurroundSegmentReader({ rootDir, libraryDir }).read(FOLDER);
    expect(recording.segments.map((s) => s.name)).toEqual(names);
    expect(recording.segments.every((s, k, a) => k === 0 || s.start >= a[k - 1].end)).toBe(true);
  });

  it('refuses a save whose result would drop a comment', async () => {
    fs.writeFileSync(workPath, read(workPath).replace('song: silent-night\n', 'song: silent-night  # hymnal id\n'));
    const [s0, w0] = [read(sidecarPath), read(workPath)];
    const w = writer();
    const loaded = await w.load(FOLDER, FILE);
    leaf(loaded.model, 's9').song = null;
    expect(await rejection(save(w, loaded))).toMatchObject({ status: 500, code: 'verify-failed' });
    expect([read(sidecarPath), read(workPath)]).toEqual([s0, w0]);
  });

  it('refuses to dissolve a group that carries notes of its own', async () => {
    fs.writeFileSync(workPath, read(workPath).replace('  title: Finale\n', '  title: Finale\n  facts:\n  - Closing set.\n'));
    const w = writer();
    const loaded = await w.load(FOLDER, FILE);
    const finale = findGroup(loaded.model.root, 'Finale');
    findGroup(loaded.model.root, 'Jingle Bells').children.push(...finale.children);
    loaded.model.root.splice(loaded.model.root.indexOf(finale), 1);
    expect(await rejection(save(w, loaded))).toMatchObject({ status: 400, code: 'invalid' });
  });

  it('runs overlapping saves one at a time: one lands, the other is 409 changed', async () => {
    const w = writer();
    const a = await w.load(FOLDER, FILE);
    const b = await w.load(FOLDER, FILE);
    Object.assign(leaf(a.model, 's0'), { name: 'AAA' });
    Object.assign(leaf(a.model, 's1'), { end: 397.25, handSet: true });
    Object.assign(leaf(b.model, 's0'), { name: 'BBB' });
    Object.assign(leaf(b.model, 's2'), { end: 500.5, handSet: true });
    const [ra, rb] = await Promise.allSettled([save(w, a), save(w, b)]);
    expect(ra.status).toBe('fulfilled');
    expect(rb).toMatchObject({ status: 'rejected', reason: { status: 409, code: 'changed' } });
    expect(rb.reason.current.versions).toEqual(ra.value.versions);
    expect(read(workPath)).toContain('name: AAA');
    expect(read(workPath)).not.toContain('BBB');
    expect(read(sidecarPath)).toContain('[168.6, 397.25]');
    expect(read(sidecarPath)).not.toContain('500.5');
  });

  it('offers the base kinds plus every kind used across the library domain', async () => {
    fs.mkdirSync(path.join(libraryDir, 'christmas', 'other'), { recursive: true });
    fs.writeFileSync(path.join(libraryDir, 'christmas', 'other', 'w.yml'), 'segments:\n  - { n: 1, name: A, kind: medley }\n');
    fs.mkdirSync(path.join(libraryDir, 'drama', 'x'), { recursive: true });
    fs.writeFileSync(path.join(libraryDir, 'drama', 'x', 'w.yml'), 'segments:\n  - { n: 1, name: A, kind: scene }\n');
    const { kinds } = await writer().load(FOLDER, FILE);
    expect(kinds).toEqual(['instrumental', 'introduction', 'medley', 'narration', 'reading', 'song', 'speech']);
  });

  it('rejects empty, dot and dot-dot file names', async () => {
    for (const name of ['', ' ', '.', '..', '../tabernacle']) {
      expect(await rejection(writer().load(FOLDER, name))).toMatchObject({ status: 404, code: 'not-found' });
    }
  });

  it('reports unreadable YAML as 422', async () => {
    const w = writer();
    const loaded = await w.load(FOLDER, FILE);
    fs.writeFileSync(workPath, 'title: [broken\n');
    expect(await rejection(save(w, loaded))).toMatchObject({ status: 422, code: 'unreadable' });
    fs.writeFileSync(sidecarPath, 'work: tabernacle/x\nspans: [\n');
    expect(await rejection(w.load(FOLDER, FILE))).toMatchObject({ status: 422, code: 'unreadable' });
  });

  it('keeps a landed save when pruning backups fails', async () => {
    const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
    const w = writer({ logger, fsp: { ...fs.promises, readdir: () => Promise.reject(new Error('EACCES')) } });
    const loaded = await w.load(FOLDER, FILE);
    leaf(loaded.model, 's0').name = 'Adeste';
    await save(w, loaded);
    expect(YAML.parse(read(workPath)).groups[0].segments[0].name).toBe('Adeste');
    expect(logger.warn).toHaveBeenCalledWith('content-segments.backups.prune-failed', expect.anything());
  });

  it('restores the sidecar with its original mode after a failed work rename', async () => {
    fs.chmodSync(sidecarPath, 0o640);
    const failing = { ...fs.promises, rename: (from, to) => (to === workPath ? Promise.reject(new Error('EIO')) : fs.promises.rename(from, to)) };
    const w = writer({ fsp: failing });
    const loaded = await w.load(FOLDER, FILE);
    Object.assign(leaf(loaded.model, 's0'), { name: 'Adeste', end: 160, handSet: true });
    await expect(save(w, loaded)).rejects.toThrow('EIO');
    expect(fs.statSync(sidecarPath).mode & 0o777).toBe(0o640);
  });

  it('finds sharers by the work file they resolve to, not the string', async () => {
    fs.rmSync(workPath);
    place(`extra/tabernacle/${FILE}.yml`);
    fs.writeFileSync(path.join(rootDir, FOLDER, 'direct.yml'), `work: extra/tabernacle/${FILE}\nmatch:\n  contentId: plex:2\n`);
    fs.mkdirSync(path.join(rootDir, 'drama'), { recursive: true });
    fs.writeFileSync(path.join(rootDir, 'drama', 'same-string.yml'), `work: tabernacle/${FILE}\nmatch:\n  contentId: plex:3\n`);
    const { sharedBy } = await writer().load(FOLDER, FILE);
    expect(sharedBy).toEqual(['christmas/tabernacle/direct']);
  });

  it('stores times in hundredths', async () => {
    const w = writer();
    const loaded = await w.load(FOLDER, FILE);
    Object.assign(leaf(loaded.model, 's1'), { end: 397.256, handSet: true });
    await save(w, loaded);
    expect(read(sidecarPath)).toContain('  - [168.6, 397.26]  # 2 O Little Town');
  });

  it('lists earlier versions newest first and restores one, keeping the replaced state as a version', async () => {
    const original = [read(sidecarPath), read(workPath)];
    let t = new Date(2026, 11, 7, 12, 0, 0);
    const w = writer({ clock: () => t });
    let loaded = await w.load(FOLDER, FILE);
    Object.assign(leaf(loaded.model, 's1'), { end: 397.25, handSet: true });
    await save(w, loaded);
    t = new Date(2026, 11, 7, 12, 0, 5);
    loaded = await w.load(FOLDER, FILE);
    Object.assign(leaf(loaded.model, 's2'), { end: 570.5, handSet: true });
    await save(w, loaded);
    const versions = await w.listVersions(FOLDER, FILE);
    expect(versions.map((v) => v.id)).toEqual(['2026-12-07/120005-000', '2026-12-07/120000-000']);
    expect(versions[1]).toMatchObject({ at: '2026-12-07T12:00:00', segments: 11, confidence: { verified: 0, derived: 5, guessed: 6, other: 0 } });
    expect(versions[0].confidence.verified).toBe(1);
    t = new Date(2026, 11, 7, 12, 1, 0);
    loaded = await w.load(FOLDER, FILE);
    const back = await w.restore(FOLDER, FILE, { id: '2026-12-07/120000-000', versions: loaded.versions });
    expect([read(sidecarPath), read(workPath)]).toEqual(original);
    expect(leaf(back.model, 's1').end).toBe(398.6);
    expect((await w.listVersions(FOLDER, FILE))[0].id).toBe('2026-12-07/120100-000');
  });

  it('refuses a restore from stale versions or of an unknown version, writing nothing', async () => {
    const w = writer();
    const loaded = await w.load(FOLDER, FILE);
    await save(w, loaded);
    const s0 = read(sidecarPath);
    expect((await rejection(w.restore(FOLDER, FILE, { id: '2026-12-07/120000-000', versions: { sidecar: 'x', work: 'y' } }))).code).toBe('changed');
    const fresh = await w.load(FOLDER, FILE);
    expect((await rejection(w.restore(FOLDER, FILE, { id: '2026-12-07/235959-999', versions: fresh.versions }))).status).toBe(404);
    expect((await rejection(w.restore(FOLDER, FILE, { id: '../../etc', versions: fresh.versions }))).status).toBe(400);
    expect(read(sidecarPath)).toBe(s0);
  });
});

