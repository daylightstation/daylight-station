import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import express from 'express';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import request from '../../../../tests/_lib/memory-http/request.mjs';
import { createPeopleRouter } from './people.mjs';
import { PeopleDirectory } from '../application/PeopleDirectory.mjs';
import { YamlNamedGuestStore } from '../adapters/YamlNamedGuestStore.mjs';

let dir;
let logged;
let named;
let directory;

function app(references = async ({ person }) => named.filter((ref) => ref.id === person.id)) {
  const server = express();
  server.use(express.json());
  server.use((req, _res, next) => { req.user = { sub: 'host', roles: ['parent'] }; next(); });
  const logger = { info: (event, data) => logged.push({ event, data }), warn() {}, error() {} };
  server.use('/people', createPeopleRouter({ householdId: 'home', directory, logger, references }));
  return server;
}

async function guest(client, id, { archive = true } = {}) {
  const revision = (await request(client).get('/people')).headers.etag;
  const created = await request(client).post('/people/guests').set('If-Match', revision).send({ id, name: id });
  if (!archive) return created.headers.etag;
  return (await request(client).post(`/people/guests/${id}/archive`).set('If-Match', created.headers.etag).send({})).headers.etag;
}

const ids = async (client) => (await request(client).get('/people?includeArchived=true')).body.people.map((p) => p.person.id);

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'people-purge-'));
  logged = [];
  named = [];
  directory = new PeopleDirectory({
    householdDirectory: { userIds: () => [], userProfile: () => null },
    guestStore: new YamlNamedGuestStore({ pathForHousehold: () => path.join(dir, 'guests.yml') }),
  });
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe('purging a guest', () => {
  it('removes an archived guest nothing names', async () => {
    const client = app();
    const revision = await guest(client, 'visitor');
    const response = await request(client).delete('/people/guests/visitor').set('If-Match', revision);
    expect(response).toMatchObject({ status: 200, body: { person: { kind: 'guest', id: 'visitor' }, purged: true } });
    expect(response.headers.etag).toBe(`"${Number(revision.slice(1, -1)) + 1}"`);
    expect(await ids(client)).toEqual([]);
    expect(logged.map((entry) => entry.event)).toContain('people.guest.purged');
  });

  it('refuses a guest that is still active', async () => {
    const client = app();
    const revision = await guest(client, 'visitor', { archive: false });
    const response = await request(client).delete('/people/guests/visitor').set('If-Match', revision);
    expect(response).toMatchObject({ status: 409, body: { code: 'not_archived' } });
    expect(await ids(client)).toEqual(['visitor']);
  });

  it('refuses a guest a program or open list still names, and says where', async () => {
    named = [{ id: 'visitor', seriesId: 'midweek', where: 'program' }];
    const client = app();
    const revision = await guest(client, 'visitor');
    const response = await request(client).delete('/people/guests/visitor').set('If-Match', revision);
    expect(response).toMatchObject({
      status: 409,
      body: { code: 'referenced', references: [{ seriesId: 'midweek', where: 'program' }] },
    });
    expect(await ids(client)).toEqual(['visitor']);
  });

  it('refuses a stale revision before asking for references', async () => {
    let asked = 0;
    const client = app(async () => { asked += 1; return []; });
    await guest(client, 'visitor');
    const response = await request(client).delete('/people/guests/visitor').set('If-Match', '"0"');
    expect(response).toMatchObject({ status: 409, body: { code: 'revision_conflict' } });
    expect(asked).toBe(0);
    expect(await ids(client)).toEqual(['visitor']);
  });

  it('refuses without a reference check, an unknown guest, and a missing revision', async () => {
    const client = app(null);
    const revision = await guest(client, 'visitor');
    expect(await request(client).delete('/people/guests/visitor').set('If-Match', revision))
      .toMatchObject({ status: 503, body: { code: 'feature_unavailable' } });
    expect(await request(client).delete('/people/guests/nobody').set('If-Match', revision))
      .toMatchObject({ status: 404, body: { code: 'not_found' } });
    expect((await request(client).delete('/people/guests/visitor')).status).toBe(428);
    expect(await ids(client)).toEqual(['visitor']);
  });
});
