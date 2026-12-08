import path from 'path';
import crypto from 'crypto';
import YAML from 'yaml';
import {
  buildContainedPath, listYamlFiles, loadYamlSafe, resolveYamlPath,
  readTextFromPathAsync, writeTextFileAsync, renameFileAsync, getFileStatsAsync,
  changeModeAsync, ensureDirAsync, readDirectoryAsync, removeFileAsync, deleteDirAsync,
} from '#system/utils/FileIO.mjs';
import { flattenWorkSegments, resolveWorkPath } from './YamlSurroundSegmentReader.mjs';
import { toEditModel, leavesOf, validateModel } from '../../domain/services/segmentEdit.mjs';
import { planSave, structureOf } from './segmentFileEdit.mjs';

/**
 * Saves a Content Segments edit back to a surround sidecar and its work file,
 * keeping every comment and every untouched byte (the text transforms live in
 * segmentFileEdit.mjs; this adapter owns paths, versions, locking and files).
 *
 * Safety, in order: saves run one at a time (two sidecars can share a work,
 * so the lock is writer-wide); versions (sha256 of the bytes at load) must
 * still match; the model must validate and the file must not be read-only; a
 * structural edit is refused while another sidecar shares the work; the new
 * texts are verified before anything is written; both originals are backed
 * up; temps (`.<file>.segments-tmp`) are renamed sidecar first, and a failed
 * work rename puts the sidecar's original bytes (and mode) back.
 */

const asArray = (v) => (Array.isArray(v) ? v : []);
const isPlainObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const isReserved = (rel) => rel.split(/[\\/]/).some((part) => part.startsWith('_'));
const sha = (text) => crypto.createHash('sha256').update(text).digest('hex');
const fail = (status, code, message, extra = {}) => Object.assign(new Error(message), { status, code, ...extra });
const pad = (n) => String(n).padStart(2, '0');
const dayOf = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const stripExt = (rel) => rel.replace(/\.(yml|yaml)$/, '');
const inside = (root, p) => !!p && p.startsWith(root + path.sep);
const titleOf = (doc, work) => (isPlainObject(doc?.piece) && doc.piece.title) || work?.title || doc?.match?.title || '';

/** Default I/O seam: the fs.promises-shaped calls this writer makes, backed by FileIO. */
const fileIoFsp = {
  readFile: (p) => readTextFromPathAsync(p),
  writeFile: (p, text, options) => writeTextFileAsync(p, text, options),
  stat: (p) => getFileStatsAsync(p),
  chmod: (p, mode) => changeModeAsync(p, mode),
  rename: (from, to) => renameFileAsync(from, to),
  mkdir: (p) => ensureDirAsync(p),
  readdir: (p) => readDirectoryAsync(p),
  rm: (p, { recursive = false, force = false } = {}) => (recursive ? deleteDirAsync(p, { force }) : removeFileAsync(p, { force })),
};

/** Kinds always offered, whatever the corpus already uses. */
export const BASE_KINDS = ['song', 'introduction', 'speech', 'narration', 'instrumental', 'reading'];
const KINDS_TTL_MS = 60_000;

/** Parse YAML or throw a coded 422, never a raw parser error. */
function parseOrFail(text, file) {
  try {
    return YAML.parse(text);
  } catch (err) {
    throw fail(422, 'unreadable', `${file} is not readable YAML: ${err.message}`);
  }
}

export class YamlSurroundSegmentWriter {
  #rootDir; #libraryDir; #backupDir; #clock; #logger; #fsp;
  #queue = Promise.resolve();
  #kindsCache = new Map();

  /**
   * @param {Object} options
   * @param {string} options.rootDir - Sidecar tree (data/content/surround)
   * @param {string} options.libraryDir - Work tree (data/content/library)
   * @param {string} options.backupDir - Dated backups of both originals (pruned after 30 days)
   * @param {() => Date} [options.clock]
   * @param {Object} [options.logger]
   * @param {Object} [options.fsp] - fs.promises-shaped stand-in (tests inject failures)
   */
  constructor({ rootDir, libraryDir, backupDir, clock = () => new Date(), logger = null, fsp = fileIoFsp }) {
    this.#rootDir = path.resolve(rootDir);
    this.#libraryDir = path.resolve(libraryDir);
    this.#backupDir = path.resolve(backupDir);
    this.#clock = clock;
    this.#logger = logger;
    this.#fsp = fsp;
  }

  /** Every readable sidecar map, as `{ rel, folder, file, doc }`. */
  #sidecars() {
    return listYamlFiles(this.#rootDir, { recursive: true })
      .filter((rel) => !isReserved(rel))
      .map((rel) => ({ rel, doc: loadYamlSafe(path.join(this.#rootDir, rel)) }))
      .filter(({ doc }) => isPlainObject(doc))
      .map(({ rel, doc }) => ({ rel, doc, folder: path.posix.dirname(rel), file: path.posix.basename(rel) }));
  }

  #libraryRoot(rel) {
    return buildContainedPath(this.#libraryDir, rel.split('/')[0]);
  }

  #workPath(rel, work) {
    const p = resolveWorkPath(this.#libraryRoot(rel), work);
    return inside(this.#libraryDir, p) ? p : null;
  }

  async listFolders() {
    const byFolder = new Map();
    for (const { folder, file, doc } of this.#sidecars()) {
      if (typeof doc.work !== 'string' || folder === '.') continue;
      const workPath = this.#workPath(folder, doc.work);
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
    if (typeof folder !== 'string' || typeof file !== 'string') throw notFound();
    const name = stripExt(file.trim());
    if (!name || name === '.' || name === '..' || isReserved(`${folder}/${name}`)) throw notFound();
    const dir = buildContainedPath(this.#rootDir, folder);
    const base = dir && buildContainedPath(dir, name);
    const sidecarPath = inside(this.#rootDir, base) ? resolveYamlPath(base) : null;
    if (!inside(this.#rootDir, sidecarPath)) throw notFound();
    const rel = path.relative(this.#rootDir, base).split(path.sep).join('/');
    if (isReserved(rel)) throw notFound();
    const sidecarText = await this.#fsp.readFile(sidecarPath, 'utf8');
    const doc = parseOrFail(sidecarText, rel);
    if (!isPlainObject(doc) || typeof doc.work !== 'string') throw notFound();
    const workPath = this.#workPath(rel, doc.work);
    if (!workPath) throw fail(404, 'work-missing', `Work ${doc.work} not found`);
    const workText = await this.#fsp.readFile(workPath, 'utf8');
    const work = parseOrFail(workText, path.relative(this.#libraryDir, workPath));
    return { rel, sidecarPath, sidecarText, doc, workPath, workText, work: isPlainObject(work) ? work : {} };
  }

  /** Base kinds plus every kind the domain's works use (cached a minute). */
  #kinds(rel) {
    const domain = rel.split('/')[0];
    const hit = this.#kindsCache.get(domain);
    if (hit && Date.now() - hit.at < KINDS_TTL_MS) return hit.kinds;
    const kinds = new Set(BASE_KINDS);
    const root = this.#libraryRoot(rel);
    for (const name of root ? listYamlFiles(root, { recursive: true }) : []) {
      if (isReserved(name)) continue;
      for (const s of flattenWorkSegments(loadYamlSafe(path.join(root, name)))) {
        if (typeof s.kind === 'string' && s.kind) kinds.add(s.kind);
      }
    }
    const sorted = [...kinds].sort();
    this.#kindsCache.set(domain, { at: Date.now(), kinds: sorted });
    return sorted;
  }

  #snapshot(f) {
    const sharedBy = this.#sidecars().filter(({ rel, doc }) => {
      if (stripExt(rel) === f.rel) return false;
      const refs = [doc.work, ...asArray(doc.parts).map((p) => p?.work)].filter((w) => typeof w === 'string');
      return refs.some((w) => this.#workPath(rel, w) === f.workPath);
    }).map(({ rel }) => stripExt(rel)).sort();
    return {
      model: toEditModel({ doc: f.doc, work: f.work }), contentId: String(f.doc.match?.contentId ?? ''),
      title: titleOf(f.doc, f.work), kinds: this.#kinds(f.rel),
      versions: { sidecar: sha(f.sidecarText), work: sha(f.workText) }, sharedBy,
    };
  }

  async load(folder, file) {
    return this.#snapshot(await this.#open(folder, file));
  }

  /**
   * Saves run one at a time, from reading the files through the last rename,
   * so a second save made from the same versions fails with 409 `changed`.
   */
  save(folder, file, body = {}) {
    const run = this.#queue.then(() => this.#save(folder, file, body));
    this.#queue = run.catch(() => {});
    return run;
  }

  async #save(folder, file, { versions, model } = {}) {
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
    const structural = structureOf(next.root) !== structureOf(m0.root);
    if (current.sharedBy.length && structural) {
      throw fail(409, 'shared-work', 'Another recording uses this work', { sharedBy: current.sharedBy });
    }
    const { sidecarOut, workOut } = planSave({
      sidecarText: f.sidecarText, doc: f.doc, workText: f.workText, work: f.work, model: next, m0, date: dayOf(this.#clock()),
    });
    try {
      await this.#write(f, sidecarOut, workOut);
    } catch (err) {
      if (err.code === 'changed' && !err.current) err.current = await this.load(folder, file);
      throw err;
    }
    this.#logger?.info?.('content-segments.saved', { sidecar: f.rel, segments: leaves.length, workChanged: workOut !== f.workText, structural });
    return this.load(folder, file);
  }

  /** The backup file names of one recording's pair, as `#write` makes them. */
  #backupNames(f) {
    const flat = (root, p) => [path.basename(root), ...path.relative(root, p).split(path.sep)].join('__');
    return { sidecar: `-${flat(this.#rootDir, f.sidecarPath)}.bak`, work: `-${flat(this.#libraryDir, f.workPath)}.bak` };
  }

  /**
   * Earlier versions of a recording, newest first: each save keeps the pair as it stood before it
   * (`<backupDir>/<day>/<stamp>-…bak`), so every entry is a state the files were really in. An
   * entry carries its id (`<day>/<stamp>`), when it was replaced (`at`, local ISO without zone) and
   * its segment and confidence counts. At most `limit` entries.
   */
  async listVersions(folder, file, { limit = 60 } = {}) {
    const f = await this.#open(folder, file);
    const names = this.#backupNames(f);
    const out = [];
    let days = [];
    try { days = (await this.#fsp.readdir(this.#backupDir)).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort().reverse(); } catch { days = []; }
    for (const day of days) {
      let entries = [];
      try { entries = await this.#fsp.readdir(path.join(this.#backupDir, day)); } catch { continue; }
      const stamps = entries.filter((n) => n.endsWith(names.sidecar)).map((n) => n.slice(0, -names.sidecar.length)).sort().reverse();
      for (const stamp of stamps) {
        if (out.length >= limit) return out;
        const counts = await this.#versionCounts(day, stamp, names);
        const [hh, mm, ss] = [stamp.slice(0, 2), stamp.slice(2, 4), stamp.slice(4, 6)];
        out.push({ id: `${day}/${stamp}`, at: `${day}T${hh}:${mm}:${ss}`, ...counts });
      }
    }
    return out;
  }

  async #versionCounts(day, stamp, names) {
    try {
      const dir = path.join(this.#backupDir, day);
      const doc = YAML.parse(await this.#fsp.readFile(path.join(dir, `${stamp}${names.sidecar}`), 'utf8'));
      const work = YAML.parse(await this.#fsp.readFile(path.join(dir, `${stamp}${names.work}`), 'utf8'));
      const leaves = leavesOf(toEditModel({ doc, work }).root);
      const confidence = { verified: 0, derived: 0, guessed: 0, other: 0 };
      for (const l of leaves) confidence[l.confidence in confidence ? l.confidence : 'other'] += 1;
      return { segments: leaves.length, confidence };
    } catch {
      return { segments: null, confidence: null };
    }
  }

  /**
   * Put the recording back as it stood in version `id` (from listVersions). It goes through the same
   * lock, version check, backups and atomic renames as a save, so the state it replaces becomes a
   * version too and a restore can itself be undone. A work shared with other recordings is put back
   * only when that leaves the work's bytes unchanged (409 `shared-work` otherwise).
   */
  restore(folder, file, { id, versions } = {}) {
    const run = this.#queue.then(() => this.#restore(folder, file, { id, versions }));
    this.#queue = run.catch(() => {});
    return run;
  }

  async #restore(folder, file, { id, versions } = {}) {
    const m = /^(\d{4}-\d{2}-\d{2})\/(\d{6}-\d{3})$/.exec(String(id ?? ''));
    if (!m) throw fail(400, 'invalid', 'No such version');
    const f = await this.#open(folder, file);
    const current = this.#snapshot(f);
    if (versions?.sidecar !== current.versions.sidecar || versions?.work !== current.versions.work) {
      throw fail(409, 'changed', 'The files changed since they were loaded', { current });
    }
    const names = this.#backupNames(f);
    const dir = path.join(this.#backupDir, m[1]);
    let sidecarOut; let workOut;
    try {
      sidecarOut = await this.#fsp.readFile(path.join(dir, `${m[2]}${names.sidecar}`), 'utf8');
      workOut = await this.#fsp.readFile(path.join(dir, `${m[2]}${names.work}`), 'utf8');
    } catch {
      throw fail(404, 'not-found', 'No such version');
    }
    parseOrFail(sidecarOut, f.rel);
    parseOrFail(workOut, path.relative(this.#libraryDir, f.workPath));
    if (current.sharedBy.length && workOut !== f.workText) {
      throw fail(409, 'shared-work', 'Another recording uses this work', { sharedBy: current.sharedBy });
    }
    await this.#write(f, sidecarOut, workOut);
    this.#logger?.info?.('content-segments.restored', { sidecar: f.rel, version: id });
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
    const modes = new Map();
    try {
      for (const [p, text] of temps) {
        const { mode } = await fsp.stat(p);
        modes.set(p, mode);
        await fsp.writeFile(tmpOf(p), text, { mode });
        await fsp.chmod(tmpOf(p), mode & 0o7777);
      }
      const [s, w] = [await fsp.readFile(f.sidecarPath, 'utf8'), await fsp.readFile(f.workPath, 'utf8')];
      if (s !== f.sidecarText || w !== f.workText) throw fail(409, 'changed', 'The files changed during the save', { current: null });
      await fsp.rename(tmpOf(f.sidecarPath), f.sidecarPath);
      if (workChanged) {
        try {
          await fsp.rename(tmpOf(f.workPath), f.workPath);
        } catch (err) {
          const back = tmpOf(f.sidecarPath);
          await fsp.writeFile(back, f.sidecarText, { mode: modes.get(f.sidecarPath) });
          await fsp.chmod(back, modes.get(f.sidecarPath) & 0o7777);
          await fsp.rename(back, f.sidecarPath);
          this.#logger?.error?.('content-segments.save.rolled-back', { sidecar: f.rel, error: err.message });
          throw err;
        }
      }
    } finally {
      await Promise.all(temps.map(([p]) => fsp.rm(tmpOf(p), { force: true })));
    }
    await this.#prune(day);
  }

  /** Drop dated backup folders older than 30 days. A failure here never fails a save that landed. */
  async #prune(today) {
    try {
      const cutoff = new Date(`${today}T00:00:00`).getTime() - 30 * 86400000;
      for (const name of await this.#fsp.readdir(this.#backupDir)) {
        if (/^\d{4}-\d{2}-\d{2}$/.test(name) && new Date(`${name}T00:00:00`).getTime() < cutoff) {
          await this.#fsp.rm(path.join(this.#backupDir, name), { recursive: true, force: true });
        }
      }
    } catch (err) {
      this.#logger?.warn?.('content-segments.backups.prune-failed', { error: err.message });
    }
  }
}

export default YamlSurroundSegmentWriter;
