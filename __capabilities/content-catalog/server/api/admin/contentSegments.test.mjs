import { describe, it, expect, vi } from 'vitest';
import express from 'express';
import request from 'supertest';
import { createAdminContentSegmentsRouter } from './contentSegments.mjs';

const loaded = { model: { root: [] }, contentId: 'plex:123', title: 'T', kinds: ['song'], versions: { sidecar: 'a', work: 'b' }, sharedBy: [] };
const coded = (status, code, extra = {}) => Object.assign(new Error(code), { status, code, ...extra });

function build({ writer = {}, peaks, chapters } = {}) {
  const w = {
    listFolders: vi.fn(async () => [{ folder: 'music/x', recordings: [] }]),
    load: vi.fn(async () => loaded),
    save: vi.fn(async () => {}),
    listVersions: vi.fn(async () => [{ id: '2026-12-07/120000-000', at: '2026-12-07T12:00:00', segments: 11 }]),
    restore: vi.fn(async () => loaded),
    ...writer,
  };
  const p = peaks ?? { window: vi.fn(async () => ({ state: 'ready', body: { bins: 'AA' } })) };
  const c = chapters ?? vi.fn(async () => ({ chapters: [{ title: 'One', start: 0, end: 60 }], duration: 600 }));
  const app = express();
  app.use('/s', createAdminContentSegmentsRouter({ writer: w, peaks: p, chapters: c, logger: {} }));
  app.use((err, req, res, next) => res.status(500).json({ error: err.message }));
  return { app, w, p, c };
}

describe('admin content segments router', () => {
  it('GET /folders', async () => {
    const { app } = build();
    const r = await request(app).get('/s/folders');
    expect(r.status).toBe(200);
    expect(r.body.folders[0].folder).toBe('music/x');
    expect(r.headers['cache-control']).toBe('no-store');
  });

  it('GET /recording merges chapters and duration', async () => {
    const { app, w, c } = build();
    const r = await request(app).get('/s/recording').query({ folder: 'music/x', file: 'a.yml' });
    expect(r.status).toBe(200);
    expect(w.load).toHaveBeenCalledWith('music/x', 'a.yml');
    expect(c).toHaveBeenCalledWith('123');
    expect(r.body).toMatchObject({ title: 'T', duration: 600, chapters: [{ title: 'One', start: 0, end: 60 }] });
    expect(r.headers['cache-control']).toBe('no-store');
  });

  it('non-plex content gets empty chapters and null duration; chapter failure degrades', async () => {
    let { app } = build({ writer: { load: async () => ({ ...loaded, contentId: 'file:x' }) } });
    let r = await request(app).get('/s/recording').query({ folder: 'f', file: 'a' });
    expect(r.body).toMatchObject({ chapters: [], duration: null });
    ({ app } = build({ chapters: async () => { throw new Error('plex down'); } }));
    r = await request(app).get('/s/recording').query({ folder: 'f', file: 'a' });
    expect(r.status).toBe(200);
    expect(r.body.chapters).toEqual([]);
  });

  it('rejects uncontained folders with 400 before the writer', async () => {
    const { app, w } = build();
    const r = await request(app).get('/s/recording').query({ folder: '../../etc', file: 'passwd' });
    expect(r.status).toBe(400);
    expect(w.load).not.toHaveBeenCalled();
    expect(r.headers['cache-control']).toBe('no-store');
  });

  it('maps writer 404 and 400 path errors', async () => {
    const { app } = build({ writer: { load: async () => { throw coded(404, 'not-found'); } } });
    const r = await request(app).get('/s/recording').query({ folder: 'f', file: 'a' });
    expect(r.status).toBe(404);
    expect(r.body.code).toBe('not-found');
  });

  it('PUT saves then returns the reloaded recording', async () => {
    const { app, w } = build();
    const body = { versions: { sidecar: 'a', work: 'b' }, model: { root: [] } };
    const r = await request(app).put('/s/recording').query({ folder: 'f', file: 'a' }).send(body);
    expect(r.status).toBe(200);
    expect(w.save).toHaveBeenCalledWith('f', 'a', body);
    expect(r.body.duration).toBe(600);
    expect(r.headers['cache-control']).toBe('no-store');
  });

  it('PUT maps 409 changed, 409 shared-work, 400 invalid', async () => {
    const cases = [
      [coded(409, 'changed', { current: loaded }), 409, 'current'],
      [coded(409, 'shared-work', { sharedBy: ['x/y'] }), 409, 'sharedBy'],
      [coded(400, 'invalid', { errors: [{ code: 'e' }] }), 400, 'errors'],
    ];
    for (const [err, status, key] of cases) {
      const { app } = build({ writer: { save: async () => { throw err; } } });
      const r = await request(app).put('/s/recording').query({ folder: 'f', file: 'a' }).send({ versions: {}, model: {} });
      expect(r.status).toBe(status);
      expect(r.body.code).toBe(err.code);
      expect(r.body[key]).toBeDefined();
    }
  });

  it('PUT without a body is 400 invalid', async () => {
    const { app } = build();
    const r = await request(app).put('/s/recording').query({ folder: 'f', file: 'a' }).send({});
    expect(r.status).toBe(400);
    expect(r.body.code).toBe('invalid');
  });

  it('unexpected errors go to the app handler', async () => {
    const { app } = build({ writer: { load: async () => { throw new Error('boom'); } } });
    const r = await request(app).get('/s/recording').query({ folder: 'f', file: 'a' });
    expect(r.status).toBe(500);
  });

  it('GET /peaks: 200, 202, 422, 400', async () => {
    let { app, p } = build();
    let r = await request(app).get('/s/peaks').query({ contentId: 'plex:123', from: 0, to: 60 });
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ bins: 'AA' });
    expect(p.window).toHaveBeenCalledWith('plex:123', 0, 60);
    expect(r.headers['cache-control']).toBe('no-store');

    ({ app } = build({ peaks: { window: async () => ({ state: 'pending' }) } }));
    r = await request(app).get('/s/peaks').query({ contentId: 'plex:123', from: 0, to: 60 });
    expect(r.status).toBe(202);
    expect(r.body).toEqual({ state: 'pending' });

    ({ app } = build({ peaks: { window: async () => ({ state: 'failed', reason: 'nope' }) } }));
    r = await request(app).get('/s/peaks').query({ contentId: 'plex:123', from: 0, to: 60 });
    expect(r.status).toBe(422);
    expect(r.body).toEqual({ reason: 'nope' });

    r = await request(app).get('/s/peaks').query({ contentId: 'plex:123', from: 'x', to: 60 });
    expect(r.status).toBe(400);
  });

  it('GET /versions lists the earlier versions', async () => {
    const { app, w } = build();
    const r = await request(app).get('/s/versions').query({ folder: 'music/x', file: 'a.yml' });
    expect(r.status).toBe(200);
    expect(w.listVersions).toHaveBeenCalledWith('music/x', 'a.yml');
    expect(r.body.versions[0].id).toBe('2026-12-07/120000-000');
  });

  it('POST /restore puts a version back and replies as GET /recording; 409 carries the code', async () => {
    const { app, w } = build();
    const r = await request(app).post('/s/restore').query({ folder: 'music/x', file: 'a.yml' }).send({ id: '2026-12-07/120000-000', versions: loaded.versions });
    expect(r.status).toBe(200);
    expect(w.restore).toHaveBeenCalledWith('music/x', 'a.yml', { id: '2026-12-07/120000-000', versions: loaded.versions });
    expect(r.body).toMatchObject({ title: 'T', duration: 600 });
    const { app: app2 } = build({ writer: { restore: vi.fn(async () => { throw coded(409, 'changed', { current: loaded }); }) } });
    const c = await request(app2).post('/s/restore').query({ folder: 'music/x', file: 'a.yml' }).send({ id: 'x', versions: loaded.versions });
    expect(c.status).toBe(409);
    expect(c.body.code).toBe('changed');
    const bad = await request(app).post('/s/restore').query({ folder: 'music/x', file: 'a.yml' }).send({});
    expect(bad.status).toBe(400);
  });
});

