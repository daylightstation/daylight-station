import { describe, it, expect, beforeEach } from 'vitest';
import express from 'express';
import request from '../../../../../tests/_lib/memory-http/request.mjs';
import { createAdminAgendasRouter } from './adminAgendas.mjs';

const calendarV1 = { frequency: 'weekly', timezone: 'UTC', week_starts_on: 'monday', default_day: 'monday' };
const seriesOf = {
  program: { schema: 'agenda-series/v2', series_id: 'program', household_id: 'h', title: 'Program' },
  weekly: { schema: 'agenda-series/v1', series_id: 'weekly', household_id: 'h', title: 'Weekly', calendar: calendarV1 },
};
const plan = { schema: 'agenda-plan/v1', plan_id: 'plan-1', series_id: 'program', household_id: 'h' };

let calls;
const planning = {
  readSeries: async ({ seriesId }) => (seriesOf[seriesId] ? { document: seriesOf[seriesId], etag: '"s"' } : null),
  readPlan: async ({ planId }) => (planId === 'plan-1' ? { document: plan, etag: '"p"' } : null),
  listPlans: async () => [{ document: plan, etag: '"p"' }],
  createPlan: async () => {
    calls.push('create');
    return { document: { plan_id: 'plan-2' }, etag: '"n"' };
  },
  publishPlan: async () => {
    calls.push('publish');
    return { document: plan, etag: '"p2"' };
  },
};

function appAs(role = 'parent') {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    if (role) {
      req.user = { sub: 'host', roles: [role] };
    }
    next();
  });
  app.use('/agendas', createAdminAgendasRouter({ householdId: 'h', planning, logger: { info() {}, warn() {} } }));
  return app;
}

const retired = { code: 'retired', message: 'This series is planned in the table.' };
const createBody = { weekOf: '2026-11-16', requestId: 'request-1', sourceRevision: 0 };

beforeEach(() => {
  calls = [];
});

describe('weekly-plan writes on a series planned as one program', () => {
  it('answers 410 retired for create, save and every lifecycle step', async () => {
    const app = appAs();
    const responses = [
      await request(app).post('/agendas/program/plans').send(createBody),
      await request(app).put('/agendas/program/plans/plan-1').set('If-Match', '"p"').send({ plan }),
      await request(app).put('/agendas/program').set('If-Match', '"s"').send({ series: seriesOf.program }),
    ];
    for (const step of ['publish', 'withdraw', 'cancel', 'archive']) {
      responses.push(await request(app).post(`/agendas/program/plans/plan-1/${step}`).set('If-Match', '"p"').send({}));
    }
    for (const response of responses) {
      expect(response.status).toBe(410);
      expect(response.body).toEqual(retired);
    }
    expect(calls).toEqual([]);
  });

  it('still reads its plans', async () => {
    const app = appAs();
    expect((await request(app).get('/agendas/program/plans')).status).toBe(200);
    expect((await request(app).get('/agendas/program/plans/plan-1')).status).toBe(200);
  });

  it('leaves weekly-plan series as they were', async () => {
    const app = appAs();
    const created = await request(app).post('/agendas/weekly/plans').send(createBody);
    expect(created.status).toBe(201);
    const published = await request(app).post('/agendas/weekly/plans/plan-1/publish').set('If-Match', '"p"').send({});
    expect(published.status).toBe(200);
    expect(calls).toEqual(['create', 'publish']);
  });

  it('answers an unauthenticated request as before, saying nothing about the series', async () => {
    const response = await request(appAs(null)).post('/agendas/program/plans').send(createBody);
    expect(response.status).toBe(401);
  });
});
