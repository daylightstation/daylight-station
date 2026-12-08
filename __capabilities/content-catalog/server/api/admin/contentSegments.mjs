import express from 'express';
import { asyncHandler } from '#system/http/middleware/index.mjs';

/**
 * Admin Content Segments Router (/api/v1/admin/content/segments)
 *
 * Thin HTTP layer over the surround segment writer and a whole-recording peaks
 * service, both injected. Folders contain `/`, so recordings are addressed by
 * query params. Coded writer errors (`status` + `code`) map straight to
 * responses; anything else falls through to the app error handler.
 * Auth is the /admin mount's job, not this router's.
 *
 * @param {Object} config
 * @param {Object} config.writer - { listFolders, load(folder, file), save(folder, file, {versions, model}) }
 * @param {Object} [config.peaks] - { window(contentId, from, to) }
 * @param {(ratingKey: string) => Promise<{chapters: Array, duration: number|null}>} [config.chapters]
 * @param {Object} [config.logger]
 */
export function createAdminContentSegmentsRouter({ writer, peaks = null, chapters = null, logger = console }) {
  if (!writer) throw new Error('createAdminContentSegmentsRouter: writer required');
  const router = express.Router();
  router.use((req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });

  const str = (v) => (typeof v === 'string' ? v : '');
  const uncontained = (s) => s.split(/[\\/]/).includes('..') || s.includes('\0');

  const target = (req, res) => {
    const folder = str(req.query.folder);
    const file = str(req.query.file);
    if (!folder || !file || uncontained(folder) || uncontained(file) || folder.startsWith('/')) {
      res.status(400).json({ code: 'bad-path', error: 'folder and file must name a recording inside the surround tree' });
      return null;
    }
    return { folder, file };
  };

  const withContext = async (loaded) => {
    const m = /^plex:(\d+)$/.exec(String(loaded?.contentId ?? ''));
    if (!m || !chapters) return { ...loaded, chapters: [], duration: null };
    try {
      const r = await chapters(m[1]);
      return { ...loaded, chapters: r?.chapters ?? [], duration: r?.duration ?? null };
    } catch (err) {
      logger.warn?.('admin.content-segments.chapters-failed', { ratingKey: m[1], error: err.message });
      return { ...loaded, chapters: [], duration: null };
    }
  };

  const coded = (err, res, next) => {
    if (!err?.status || !err?.code) return next(err);
    const body = { code: err.code, error: err.message };
    if (err.current !== undefined) body.current = err.current;
    if (err.sharedBy !== undefined) body.sharedBy = err.sharedBy;
    if (err.errors !== undefined) body.errors = err.errors;
    return res.status(err.status).json(body);
  };

  router.get('/folders', asyncHandler(async (req, res) => {
    res.json({ folders: await writer.listFolders() });
  }));

  router.get('/recording', async (req, res, next) => {
    try {
      const t = target(req, res);
      if (!t) return;
      res.json(await withContext(await writer.load(t.folder, t.file)));
    } catch (err) { coded(err, res, next); }
  });

  router.put('/recording', express.json({ limit: '1mb' }), async (req, res, next) => {
    try {
      const t = target(req, res);
      if (!t) return;
      const { versions, model } = req.body || {};
      if (!versions || !model) return res.status(400).json({ code: 'invalid', error: 'versions and model required', errors: [] });
      await writer.save(t.folder, t.file, { versions, model });
      res.json(await withContext(await writer.load(t.folder, t.file)));
    } catch (err) { coded(err, res, next); }
  });

  // Earlier versions of a recording (each save keeps the pair it replaced), newest first.
  router.get('/versions', async (req, res, next) => {
    try {
      const t = target(req, res);
      if (!t) return;
      res.json({ versions: await writer.listVersions(t.folder, t.file) });
    } catch (err) { coded(err, res, next); }
  });

  // Put a recording back as it stood in one of those versions; replies as GET /recording does.
  router.post('/restore', express.json({ limit: '64kb' }), async (req, res, next) => {
    try {
      const t = target(req, res);
      if (!t) return;
      const { id, versions } = req.body || {};
      if (!id || !versions) return res.status(400).json({ code: 'invalid', error: 'id and versions required', errors: [] });
      await writer.restore(t.folder, t.file, { id, versions });
      res.json(await withContext(await writer.load(t.folder, t.file)));
    } catch (err) { coded(err, res, next); }
  });

  router.get('/peaks', asyncHandler(async (req, res) => {
    if (!peaks) return res.status(422).json({ reason: 'peaks unavailable' });
    const from = Number(req.query.from);
    const to = Number(req.query.to);
    if (!str(req.query.contentId) || !Number.isFinite(from) || !Number.isFinite(to) || to <= from) {
      return res.status(400).json({ code: 'invalid', error: 'contentId, from and to (to > from) required' });
    }
    const r = await peaks.window(req.query.contentId, from, to);
    if (r.state === 'ready') return res.json(r.body);
    if (r.state === 'pending') return res.status(202).json({ state: 'pending' });
    return res.status(422).json({ reason: r.reason });
  }));

  return router;
}
