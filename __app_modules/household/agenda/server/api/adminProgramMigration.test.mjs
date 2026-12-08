import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import express from 'express';
import { mkdtempSync, rmSync, cpSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import yaml from 'js-yaml';
import request from '../../../../../tests/_lib/memory-http/request.mjs';
import { YamlProgramStore } from '../adapters/YamlProgramStore.mjs';
import { AgendaWriteLanes } from '../adapters/AgendaWriteLanes.mjs';
import { OccurrenceWriter } from '../application/OccurrenceWriter.mjs';
import { ProgramMigration } from '../application/ProgramMigration.mjs';
import { createAdminAgendasRouter } from './adminAgendas.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const fixtures = path.join(here, '..', 'application', '__fixtures__', 'program-migration');
const logger = { info() {}, warn() {}, error() {} };
const base = '/agendas/together/program-migration';

let dir;
let app;
const seriesFile = () => path.join(dir, 'agendas', 'series', 'together', 'series.yml');
const schema = () => yaml.load(readFileSync(seriesFile(), 'utf8')).schema;
// The CLI saves the dry run as indented JSON with a newline; its sha256 is the review digest.
const digestOf = (body) => createHash('sha256').update(`${JSON.stringify(body, null, 2)}\n`).digest('hex');

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'agenda-http-'));
  cpSync(fixtures, path.join(dir, 'agendas', 'series', 'together'), { recursive: true });
  const clock = () => new Date('2026-12-08T20:00:00Z');
  const store = new YamlProgramStore({ pathForHousehold: () => dir, lanes: new AgendaWriteLanes() });
  const sequenceSource = { sequence: async () => ({ ids: [] }) };
  const directory = { resolve: async () => null };
  const writer = new OccurrenceWriter({ store, directory, sequenceSource, clock, logger });
  const programMigration = new ProgramMigration({ store, writer, clock, logger });
  app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.user = { sub: 'host', roles: ['parent'] };
    next();
  });
  app.use('/agendas', createAdminAgendasRouter({ householdId: 'home', planning: null, programMigration, logger }));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe('program migration routes', () => {
  it('applies only the reviewed dry run, then refuses a second apply', async () => {
    const dryRun = await request(app).post(`${base}/dry-run`).send({ meetingDay: 'sunday' });
    const wrong = await request(app).post(`${base}/apply`).send({ meetingDay: 'sunday', reviewDigest: 'a'.repeat(64) });
    expect(wrong.status).toBe(409);
    expect(wrong.body.code).toBe('review_mismatch');
    expect(schema()).toBe('agenda-series/v1');

    const reviewDigest = digestOf(dryRun.body);
    const applied = await request(app).post(`${base}/apply`).send({ meetingDay: 'sunday', reviewDigest });
    expect(applied.status).toBe(200);
    expect(applied.body).toMatchObject({ held: 3, converted: 1, backup: 'pre-program-2026-12-08' });
    expect(schema()).toBe('agenda-series/v2');

    const again = await request(app).post(`${base}/apply`).send({ meetingDay: 'sunday', reviewDigest });
    expect(again.status).toBe(409);
    expect(again.body.code).toBe('already_migrated');
  });

  it('asks for a digest of the reviewed dry run', async () => {
    const response = await request(app).post(`${base}/apply`).send({ meetingDay: 'sunday' });
    expect(response.status).toBe(422);
    expect(schema()).toBe('agenda-series/v1');
  });

  it('rolls back to a named backup', async () => {
    const dryRun = await request(app).post(`${base}/dry-run`).send({ meetingDay: 'sunday' });
    const reviewDigest = digestOf(dryRun.body);
    const applied = await request(app).post(`${base}/apply`).send({ meetingDay: 'sunday', reviewDigest });
    const rolled = await request(app).post(`${base}/rollback`).send({ backup: applied.body.backup });
    expect(rolled.status).toBe(200);
    expect(schema()).toBe('agenda-series/v1');
    const missing = await request(app).post(`${base}/rollback`).send({ backup: 'pre-program-2000-01-01' });
    expect(missing.status).toBe(404);
  });
});
