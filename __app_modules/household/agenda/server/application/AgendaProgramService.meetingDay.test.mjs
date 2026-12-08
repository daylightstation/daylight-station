import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import express from 'express';
import { mkdtempSync, rmSync, writeFileSync, mkdirSync, readdirSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import yaml from 'js-yaml';
import request from '../../../../../tests/_lib/memory-http/request.mjs';
import { YamlProgramStore } from '../adapters/YamlProgramStore.mjs';
import { YamlAgendaRepository } from '../adapters/YamlAgendaRepository.mjs';
import { AgendaWriteLanes } from '../adapters/AgendaWriteLanes.mjs';
import { OccurrenceWriter } from './OccurrenceWriter.mjs';
import { AgendaProgramService } from './AgendaProgramService.mjs';
import { createAdminAgendasRouter } from '../api/adminAgendas.mjs';

const ids = { householdId: 'home', seriesId: 'weekly' };
// Meets on Mondays: Nov 30, Dec 7, Dec 14, Dec 21 …
const series = {
  schema: 'agenda-series/v2',
  household_id: 'home',
  series_id: 'weekly',
  revision: 0,
  title: 'Weekly',
  status: 'active',
  calendar: { frequency: 'weekly', timezone: 'America/Los_Angeles', meeting_day: 'monday', rollover: '03:00' },
};
const program = {
  schema: 'agenda-program/v1',
  household_id: 'home',
  series_id: 'weekly',
  revision: 2,
  people: [{ id: 'p1', person: { kind: 'user', id: 'reader-a' } }],
  sections: [{ uid: 'main', rows: ['a'] }],
  rows: {
    a: {
      title: 'Song',
      item: {},
      rule: { kind: 'pick', when_empty: 'hold' },
      span: { from: '2026-12-07', until: null },
      cells: {
        '2026-12-07': { input: 'x:held' },
        '2026-12-14': { input: 'x:next' },
        '2026-12-21': { input: 'x:later' },
      },
    },
  },
  occurrences: { '2026-12-21': { note: 'bring snacks' } },
};

const directory = { resolve: async () => ({ display: { name: 'Reader', avatar: null } }) };
const sequenceSource = { sequence: async () => ({ ids: [], title: 'None' }) };
const logs = [];
const logger = {
  info: (event, data) => logs.push({ event, data }),
  warn: (event, data) => logs.push({ event, data }),
  error: (event, data) => logs.push({ event, data }),
};
const events = (name) => logs.filter((entry) => entry.event === name);

let dir;
let now;
let store;
let repository;
let service;
const seriesDir = () => path.join(dir, 'agendas', 'series', 'weekly');
const listFiles = (...folder) => {
  const target = path.join(seriesDir(), 'plans', ...folder);
  return existsSync(target) ? readdirSync(target).filter((name) => name.endsWith('.yml')).sort() : [];
};
const etag = async () => (await repository.readSeries(ids)).etag;
const change = async (meetingDay, expectedEtag) => service.changeMeetingDay({
  ...ids, meetingDay, expectedEtag: expectedEtag ?? await etag(), actor: 'reader-a',
});

beforeEach(async () => {
  dir = mkdtempSync(path.join(tmpdir(), 'agenda-day-'));
  logs.length = 0;
  const clock = () => now;
  const lanes = new AgendaWriteLanes();
  store = new YamlProgramStore({ pathForHousehold: () => dir, lanes });
  repository = new YamlAgendaRepository({ pathForHousehold: () => dir, lanes });
  const writer = new OccurrenceWriter({ store, directory, sequenceSource, clock, logger });
  service = new AgendaProgramService({ store, writer, clock, logger, seriesRepository: repository });
  mkdirSync(path.join(seriesDir(), 'plans'), { recursive: true });
  writeFileSync(path.join(seriesDir(), 'series.yml'), yaml.dump(series));
  await store.writeProgram({ ...ids, document: program });
  // Wed Dec 2: the lists for Dec 7 and Dec 14 are written.
  now = new Date('2026-12-02T20:00:00Z');
  await service.keepCurrent(ids);
  // Thu Dec 10, 20:00: Dec 7 is held; Dec 14 and Dec 21 are open.
  now = new Date('2026-12-11T04:00:00Z');
  await service.keepCurrent(ids);
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe('changeMeetingDay', () => {
  it('moves the future dates to the Sunday before and leaves the held meeting alone', async () => {
    expect(listFiles()).toEqual(['occ-2026-12-07.yml', 'occ-2026-12-14.yml', 'occ-2026-12-21.yml']);
    const result = await change('sunday');
    expect(result).toMatchObject({ revision: 3, shift: -1 });
    expect(result.dates).toMatchObject({ '2026-12-14': '2026-12-13', '2026-12-21': '2026-12-20' });
    expect(result.series.document).toMatchObject({
      revision: 1,
      calendar: { meeting_day: 'sunday', rollover: '03:00', since: '2026-12-13' },
    });

    const saved = (await store.readProgram(ids)).document;
    expect(saved.revision).toBe(3);
    expect(saved.rows.a.cells).toEqual({
      '2026-12-07': { input: 'x:held' },
      '2026-12-13': { input: 'x:next' },
      '2026-12-20': { input: 'x:later' },
    });
    expect(saved.occurrences).toEqual({ '2026-12-20': { note: 'bring snacks' } });
    expect(Object.keys((await store.readHistory(ids)).held)).toEqual(['2026-12-07']);

    // The old open lists are set aside; the new current and next are written.
    expect(listFiles('_rescheduled')).toEqual(['occ-2026-12-14.yml', 'occ-2026-12-21.yml']);
    expect(listFiles()).toEqual(['occ-2026-12-07.yml', 'occ-2026-12-13.yml', 'occ-2026-12-20.yml']);
    const held = await store.readOccurrence({ ...ids, date: '2026-12-07' });
    expect(held.document.status).toBe('held');
    const next = await store.readOccurrence({ ...ids, date: '2026-12-13' });
    expect(next.document.list.sections[0].items[0].input).toBe('x:next');

    const [logged] = events('agenda.series.meeting_day_changed');
    expect(logged.data).toMatchObject({ seriesId: 'weekly', from: 'monday', to: 'sunday', programRevision: 3 });
    expect(logged.data.dates['2026-12-14']).toBe('2026-12-13');
  });

  it('shows the held meeting, not the new day, in past columns, and never fills the new day in backfill', async () => {
    await change('sunday');
    const table = await service.table(ids);
    const dates = table.columns.map((column) => column.date);
    expect(dates).toContain('2026-12-07');
    expect(dates).not.toContain('2026-12-06');
    expect(table.current.date).toBe('2026-12-13');
    expect(table.series.etag).toBe(await etag());

    // Mon Dec 14 evening: Sun Dec 13 has passed and is held; Dec 6 was never a meeting.
    now = new Date('2026-12-15T03:00:00Z');
    await service.keepCurrent(ids);
    expect(Object.keys((await store.readHistory(ids)).held).sort()).toEqual(['2026-12-07', '2026-12-13']);
    expect(events('agenda.occurrence.backfilled')).toEqual([]);
  });

  it('moves a Sunday series to the Monday after', async () => {
    await change('sunday');
    const result = await change('monday');
    expect(result.shift).toBe(1);
    const saved = (await store.readProgram(ids)).document;
    expect(Object.keys(saved.rows.a.cells)).toEqual(['2026-12-07', '2026-12-14', '2026-12-21']);
    expect(listFiles()).toEqual(['occ-2026-12-07.yml', 'occ-2026-12-14.yml', 'occ-2026-12-21.yml']);
    expect(listFiles('_rescheduled')).toEqual(expect.arrayContaining(['occ-2026-12-13.yml', 'occ-2026-12-20.yml']));
  });

  it('refuses a stale series ETag and changes nothing', async () => {
    await expect(change('sunday', '"stale"')).rejects.toMatchObject({ code: 'revision_conflict' });
    expect((await store.readProgram(ids)).document.revision).toBe(2);
    expect(listFiles('_rescheduled')).toEqual([]);
  });

  it('refuses while the meeting is tonight, and the same day', async () => {
    await expect(change('monday')).rejects.toMatchObject({ code: 'same_meeting_day' });
    now = new Date('2026-12-15T03:00:00Z'); // Mon Dec 14, 19:00
    await expect(change('sunday')).rejects.toMatchObject({ code: 'meeting_tonight' });
    const stored = await repository.readSeries(ids);
    expect(stored.document.calendar.meeting_day).toBe('monday');
    expect(Object.keys((await store.readProgram(ids)).document.rows.a.cells)).toContain('2026-12-14');
  });

  it('runs under the series lane: a command batch waits for it', async () => {
    const current = await etag();
    const moving = change('sunday', current);
    const command = { op_id: 'op-1', type: 'set-note', date: '2026-12-13', note: 'after the move' };
    const applying = service.applyCommands({ ...ids, commands: [command] });
    const [moved, applied] = await Promise.all([moving, applying]);
    // The batch started second and was applied to the moved program.
    expect(moved.revision).toBe(3);
    expect(applied).toMatchObject({ applied: ['op-1'], revision: 4 });
    expect((await store.readProgram(ids)).document.occurrences['2026-12-13']).toEqual({ note: 'after the move' });
  });
});

describe('PUT /:seriesId/calendar', () => {
  let app;
  beforeEach(() => {
    app = express();
    app.use(express.json());
    app.use((req, _res, next) => {
      req.user = { sub: 'host', roles: ['parent'] };
      next();
    });
    app.use('/agendas', createAdminAgendasRouter({ householdId: 'home', planning: null, program: service, logger }));
  });

  it('needs If-Match, a weekday, and the current ETag', async () => {
    const url = '/agendas/weekly/calendar';
    expect((await request(app).put(url).send({ meeting_day: 'sunday' })).status).toBe(428);
    const bad = await request(app).put(url).set('If-Match', await etag()).send({ meeting_day: 'someday' });
    expect(bad).toMatchObject({ status: 422, body: { code: 'invalid_request' } });
    const stale = await request(app).put(url).set('If-Match', '"stale"').send({ meeting_day: 'sunday' });
    expect(stale).toMatchObject({ status: 409, body: { code: 'revision_conflict' } });
  });

  it('changes the day and answers the new series ETag', async () => {
    const response = await request(app).put('/agendas/weekly/calendar')
      .set('If-Match', await etag()).send({ meeting_day: 'sunday' });
    expect(response).toMatchObject({ status: 200, body: { revision: 3, shift: -1 } });
    expect(response.body.series.calendar.meeting_day).toBe('sunday');
    expect(response.headers.etag).toBe(await etag());
  });

  it('answers 409 meeting_tonight during the meeting', async () => {
    now = new Date('2026-12-15T03:00:00Z');
    const response = await request(app).put('/agendas/weekly/calendar')
      .set('If-Match', await etag()).send({ meeting_day: 'sunday' });
    expect(response).toMatchObject({ status: 409, body: { code: 'meeting_tonight' } });
  });
});
