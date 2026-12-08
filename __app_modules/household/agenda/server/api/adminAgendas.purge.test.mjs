import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import express from 'express';
import { mkdtempSync, rmSync, mkdirSync, writeFileSync, readdirSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import yaml from 'js-yaml';
import request from '../../../../../tests/_lib/memory-http/request.mjs';
import { YamlAgendaRepository } from '../adapters/YamlAgendaRepository.mjs';
import { AgendaWriteLanes } from '../adapters/AgendaWriteLanes.mjs';
import { AgendaPlanningService } from '../application/AgendaPlanningService.mjs';
import { createAdminAgendasRouter } from './adminAgendas.mjs';

const v1 = {
  schema: 'agenda-series/v1', series_id: 'together', household_id: 'home', revision: 0, title: 'Together',
  calendar: { frequency: 'weekly', timezone: 'UTC', week_starts_on: 'monday', default_day: 'monday' },
  status: 'active', defaults: { participants: [], list: { sections: [] }, activity_settings: {} },
};
const v2 = {
  schema: 'agenda-series/v2', household_id: 'home', series_id: 'midweek', revision: 0, title: 'Midweek',
  status: 'active',
  calendar: { frequency: 'weekly', timezone: 'UTC', meeting_day: 'wednesday', rollover: '03:00' },
};

let dir;
let app;
let repository;
let logged;
const seriesRoot = () => path.join(dir, 'agendas', 'series');
const purgedRoot = () => path.join(dir, 'agendas', '_purged');

function writeSeries(document) {
  const folder = path.join(seriesRoot(), document.series_id);
  mkdirSync(path.join(folder, 'plans'), { recursive: true });
  writeFileSync(path.join(folder, 'series.yml'), yaml.dump(document));
  writeFileSync(path.join(folder, 'plans', 'occ-2026-01-07.yml'), 'kept: true\n');
}

async function archive(seriesId) {
  const current = await request(app).get(`/agendas/${seriesId}`);
  return request(app).post(`/agendas/${seriesId}/archive`).set('If-Match', current.headers.etag).send({});
}

const purge = (seriesId, confirmTitle) => request(app).delete(`/agendas/${seriesId}`).send({ confirmTitle });
const listed = async () => (await repository.listSeries({ householdId: 'home' })).map((s) => s.document.series_id);

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'agenda-purge-'));
  logged = [];
  repository = new YamlAgendaRepository({ pathForHousehold: () => dir, lanes: new AgendaWriteLanes() });
  const logger = { info: (event, data) => logged.push({ event, data }), warn() {}, error() {} };
  const planning = new AgendaPlanningService({
    repository, clock: () => new Date('2026-12-08T15:30:00.123Z'), ids: {},
    validateActivities: async () => ({ valid: true, errors: [] }), logger,
  });
  writeSeries(v1);
  writeSeries(v2);
  app = express();
  app.use(express.json());
  app.use((req, _res, next) => { req.user = { sub: 'host', roles: ['parent'] }; next(); });
  app.use('/agendas', createAdminAgendasRouter({ householdId: 'home', planning, logger }));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe('purging a series', () => {
  it('refuses an active series', async () => {
    expect(await purge('midweek', 'Midweek')).toMatchObject({ status: 409, body: { code: 'not_archived' } });
    expect(await listed()).toContain('midweek');
  });

  it('archives a program series, then refuses a title that is not exact', async () => {
    const archived = await archive('midweek');
    expect(archived).toMatchObject({ status: 200, body: { status: 'archived', revision: 1 } });
    expect(archived.body.schema).toBe('agenda-series/v2');
    expect(await purge('midweek', 'midweek')).toMatchObject({ status: 422, body: { code: 'title_mismatch' } });
    expect(await purge('midweek', 'Midweek ')).toMatchObject({ status: 422, body: { code: 'title_mismatch' } });
    expect((await request(app).delete('/agendas/midweek').send({})).status).toBe(422);
    expect(await listed()).toContain('midweek');
  });

  it('moves an archived series under _purged, out of the series list', async () => {
    expect((await archive('together')).status).toBe(200);
    const response = await purge('together', 'Together');
    expect(response).toMatchObject({
      status: 200,
      body: { seriesId: 'together', purgedTo: 'agendas/_purged/together-20261208T153000Z' },
    });
    expect(await listed()).toEqual(['midweek']);
    expect(existsSync(path.join(seriesRoot(), 'together'))).toBe(false);
    const moved = path.join(purgedRoot(), 'together-20261208T153000Z');
    expect(readdirSync(moved).sort()).toEqual(['plans', 'series.yml']);
    expect(readdirSync(path.join(moved, 'plans'))).toEqual(['occ-2026-01-07.yml']);
    expect(logged.find((entry) => entry.event === 'agenda.series.purged').data)
      .toMatchObject({ seriesId: 'together', purgedTo: 'agendas/_purged/together-20261208T153000Z' });
    expect((await request(app).get('/agendas/together')).status).toBe(404);
  });

  it('never overwrites an earlier purge with the same stamp', async () => {
    mkdirSync(path.join(purgedRoot(), 'together-20261208T153000Z'), { recursive: true });
    await archive('together');
    const response = await purge('together', 'Together');
    expect(response.body.purgedTo).toBe('agendas/_purged/together-20261208T153000Z.1');
  });

  it('answers 404 for an unknown series', async () => {
    expect(await purge('missing', 'Missing')).toMatchObject({ status: 404, body: { code: 'not_found' } });
  });

  it('skips _-prefixed folders when listing series', async () => {
    mkdirSync(path.join(seriesRoot(), '_purged', 'old'), { recursive: true });
    mkdirSync(path.join(seriesRoot(), '_backups'), { recursive: true });
    expect((await listed()).sort()).toEqual(['midweek', 'together']);
  });
});
