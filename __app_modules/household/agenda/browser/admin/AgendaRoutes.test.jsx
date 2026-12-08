import React from 'react';
import { MantineProvider } from '@mantine/core';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AgendaPlanRoute, AgendaSeriesRoute, AgendaWeekRoute } from './AgendaRoutes.jsx';
import { createFakeServer } from './journeys/fakeServer.js';
import { eveningSeries } from './journeys/fixtures.js';
import { stubCatalog } from './journeys/harness.jsx';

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

  it('a weekly series shows that weekly plans are retired, with no editors', async () => {
    renderAt('/admin/content/agendas/series-w', weeklyClient());
    expect(await screen.findByText(/uses weekly plans, which are retired/)).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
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

  it('a weekly series\' plan and week addresses show the same note', async () => {
    renderAt('/admin/content/agendas/series-w/plans/p', weeklyClient());
    expect(await screen.findByText(/Migrate it to the planner/)).toBeTruthy();
  });

  it('a weekly series\' week address shows the note too', async () => {
    renderAt('/admin/content/agendas/series-w/weeks/2026-01-05', weeklyClient());
    expect(await screen.findByText(/Migrate it to the planner/)).toBeTruthy();
  });
});
