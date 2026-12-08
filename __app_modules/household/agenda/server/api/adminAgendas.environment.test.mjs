import { describe, it, expect } from 'vitest';
import express from 'express';
import request from '../../../../../tests/_lib/memory-http/request.mjs';
import { createAdminAgendasRouter } from './adminAgendas.mjs';

const logger = { info() {}, warn() {}, error() {} };

function app({ role = 'parent', dataRoot, planning = {} } = {}) {
  const server = express();
  server.use(express.json());
  server.use((req, _res, next) => {
    if (role) {
      req.user = { sub: 'host', roles: [role] };
    }
    next();
  });
  const options = { householdId: 'h', planning, logger };
  if (dataRoot !== undefined) {
    options.dataRoot = dataRoot;
  }
  server.use('/agendas', createAdminAgendasRouter(options));
  return server;
}

describe('GET /_environment', () => {
  it('answers shadow when composition says the server reads a shadow tree', async () => {
    const res = await request(app({ dataRoot: 'shadow' })).get('/agendas/_environment');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ dataRoot: 'shadow' });
    expect(res.headers['cache-control']).toBe('no-store');
  });

  it('answers household by default and for any other value', async () => {
    for (const dataRoot of [undefined, 'household', 'Shadow', '', null]) {
      const res = await request(app({ dataRoot })).get('/agendas/_environment');
      expect(res.body).toEqual({ dataRoot: 'household' });
    }
  });

  it('is never read as a series id', async () => {
    let asked = 0;
    const planning = { readSeries: async () => { asked += 1; return null; } };
    const res = await request(app({ dataRoot: 'shadow', planning })).get('/agendas/_environment');
    expect(res.body).toEqual({ dataRoot: 'shadow' });
    expect(asked).toBe(0);
  });

  it('answers even when the agenda service is not installed', async () => {
    const res = await request(app({ dataRoot: 'shadow', planning: null })).get('/agendas/_environment');
    expect(res).toMatchObject({ status: 200, body: { dataRoot: 'shadow' } });
  });

  it('needs the same host authority as the other routes', async () => {
    expect((await request(app({ role: null, dataRoot: 'shadow' })).get('/agendas/_environment')).status).toBe(401);
    expect((await request(app({ role: 'member', dataRoot: 'shadow' })).get('/agendas/_environment')).status).toBe(403);
  });
});
