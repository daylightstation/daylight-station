import React from 'react';
import { MantineProvider } from '@mantine/core';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AgendaPlanRoute, AgendaSeriesRoute, AgendaWeekRoute } from './AgendaRoutes.jsx';
import AgendasIndex from './AgendasIndex.jsx';
import { createFakeServer } from './journeys/fakeServer.js';
import { eveningSeries } from './journeys/fixtures.js';
import { stubCatalog } from './journeys/harness.jsx';

vi.mock('./AgendaSeriesPage.jsx', () => ({ default: () => <div>Weekly series page</div> }));
vi.mock('./AgendaPlanEditor.jsx', () => ({ default: () => <div>Weekly plan editor</div> }));
vi.mock('./AgendaWeekRedirect.jsx', () => ({ AgendaWeekRedirect: () => <div>Weekly week redirect</div> }));
vi.mock('../../../../../__capabilities/content-catalog/browser/admin/CapabilityWarning.jsx', () => ({
  CapabilityWarning: () => null,
}));

function Where() {
  const location = useLocation();
  return <div data-testid="where">{location.pathname + location.search}</div>;
}

function renderAt(path, client) {
  render(
    <MantineProvider env="test">
      <MemoryRouter initialEntries={[path]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <Routes>
          <Route path="/admin/content/agendas" element={<AgendasIndex client={client} />} />
          <Route
            path="/admin/content/agendas/:seriesId"
            element={<><Where /><AgendaSeriesRoute client={client} /></>}
          />
          <Route path="/admin/content/agendas/:seriesId/weeks/:weekOf" element={<AgendaWeekRoute client={client} />} />
          <Route path="/admin/content/agendas/:seriesId/plans/:planId" element={<AgendaPlanRoute client={client} />} />
        </Routes>
      </MemoryRouter>
    </MantineProvider>,
  );
}

function weeklyClient() {
  const refused = Object.assign(new Error('This series still uses weekly plans'), {
    status: 409,
    code: 'series_not_migrated',
  });
  return { table: vi.fn(async () => { throw refused; }) };
}

beforeEach(() => {
  stubCatalog();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('agenda routes', () => {
  it('a table series opens the planner', async () => {
    renderAt('/admin/content/agendas/series-a', createFakeServer(eveningSeries()));
    expect(await screen.findByRole('heading', { name: 'Family Night' })).toBeTruthy();
    expect(document.querySelector('.lists-view.has-columns')).toBeTruthy();
  });

  it('a weekly series keeps its page', async () => {
    renderAt('/admin/content/agendas/series-w', weeklyClient());
    expect(await screen.findByText('Weekly series page')).toBeTruthy();
  });

  it('an old week address opens the planner at that week\'s meeting', async () => {
    renderAt('/admin/content/agendas/series-a/weeks/2026-01-05', createFakeServer(eveningSeries()));
    await waitFor(() => {
      expect(screen.getByTestId('where').textContent).toBe('/admin/content/agendas/series-a?date=2026-01-11');
    });
  });

  it('an old plan address opens the planner at its meeting date', async () => {
    const client = createFakeServer(eveningSeries());
    client.plan = vi.fn(async () => ({ document: { week_of: '2025-12-22' } }));
    renderAt('/admin/content/agendas/series-a/plans/ap_0123456789abcdef', client);
    await waitFor(() => {
      expect(screen.getByTestId('where').textContent).toBe('/admin/content/agendas/series-a?date=2025-12-28');
    });
  });

  it('a written list address needs no read', async () => {
    const client = createFakeServer(eveningSeries());
    client.plan = vi.fn();
    renderAt('/admin/content/agendas/series-a/plans/occ-2026-01-18', client);
    await waitFor(() => {
      expect(screen.getByTestId('where').textContent).toBe('/admin/content/agendas/series-a?date=2026-01-18');
    });
    expect(client.plan).not.toHaveBeenCalled();
  });

  it('weekly series keep their plan and week pages', async () => {
    renderAt('/admin/content/agendas/series-w/plans/p', weeklyClient());
    expect(await screen.findByText('Weekly plan editor')).toBeTruthy();
  });

  it('the agendas page opens the one active table series directly', async () => {
    const server = createFakeServer(eveningSeries());
    server.seriesList = vi.fn(async () => ({
      document: {
        series: [
          { document: { series_id: 'series-a', title: 'Family Night', status: 'active', schema: 'agenda-series/v2' } },
          { document: { series_id: 'old', title: 'Old', status: 'archived' } },
        ],
      },
    }));
    renderAt('/admin/content/agendas', server);
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/admin/content/agendas/series-a'));
  });

  it('with a program series beside a weekly one, both are listed and the program series reads no plans', async () => {
    const client = {
      seriesList: vi.fn(async () => ({
        document: {
          series: [
            { document: { series_id: 'series-a', title: 'Family Night', status: 'active', schema: 'agenda-series/v2' } },
            { document: { series_id: 'series-w', title: 'Weekday Plan', status: 'active' } },
          ],
        },
      })),
      plans: vi.fn(async () => ({ document: { plans: [] } })),
      planningContext: vi.fn(async () => ({ document: { thisWeek: '2026-01-05', nextWeek: '2026-01-12' } })),
    };
    renderAt('/admin/content/agendas', client);
    expect(await screen.findByRole('link', { name: 'Family Night' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Weekday Plan' })).toBeTruthy();
    expect(client.plans.mock.calls.map(([seriesId]) => seriesId)).toEqual(['series-w']);
    expect(client.planningContext.mock.calls.map(([seriesId]) => seriesId)).toEqual(['series-w']);
  });
});
