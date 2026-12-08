import React from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MantineProvider } from '@mantine/core';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import AgendasIndex from './AgendasIndex.jsx';

// Wed Jan 7 2026, noon in Los Angeles.
const NOW = () => new Date('2026-01-07T20:00:00Z');
const calendar = (meetingDay) => ({ frequency: 'weekly', timezone: 'America/Los_Angeles', meeting_day: meetingDay, rollover: '03:00' });
const program = (id, title, meetingDay, extra = {}) => ({
  document: { schema: 'agenda-series/v2', series_id: id, title, status: 'active', calendar: calendar(meetingDay), ...extra },
});

function Where() {
  return <div data-testid="where">{useLocation().pathname}</div>;
}

function renderIndex(client) {
  render(
    <MantineProvider env="test">
      <MemoryRouter initialEntries={['/admin/content/agendas']} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <Routes>
          <Route path="/admin/content/agendas" element={<AgendasIndex client={client} now={NOW} />} />
          <Route path="/admin/content/agendas/:seriesId" element={<Where />} />
        </Routes>
      </MemoryRouter>
    </MantineProvider>,
  );
}

afterEach(() => vi.restoreAllMocks());

it('lists a single program series instead of opening it', async () => {
  const client = { seriesList: vi.fn(async () => ({ document: { series: [program('evening', 'Evening', 'sunday')] } })) };
  renderIndex(client);
  const card = await screen.findByTestId('agenda-card-evening');
  expect(card).toHaveAttribute('href', '/admin/content/agendas/evening');
  expect(screen.queryByTestId('where')).toBeNull();
  expect(screen.getByText('Agendas')).toBeTruthy();
});

it('shows each card\'s meeting day, its next meeting and its picture', async () => {
  const client = { seriesList: vi.fn(async () => ({ document: { series: [
    program('evening', 'Evening', 'sunday', { image: '/media/img/lists/art.jpg' }),
    program('midweek', 'Midweek', 'wednesday'),
    program('acceptance-x', 'Acceptance', 'friday'),
  ] } })) };
  renderIndex(client);
  const evening = await screen.findByTestId('agenda-card-evening');
  expect(within(evening).getByText('Sundays')).toBeTruthy();
  expect(within(evening).getByText('Next: Sun Jan 11')).toBeTruthy();
  expect(within(evening).getByRole('img', { name: 'Evening' })).toBeTruthy();
  const midweek = screen.getByTestId('agenda-card-midweek');
  expect(within(midweek).getByText('Wednesdays')).toBeTruthy();
  expect(within(midweek).getByText('Tonight')).toBeTruthy();
  // Test series are real data until removed: shown like any other.
  expect(screen.getByTestId('agenda-card-acceptance-x')).toBeTruthy();
});

it('reads only the series list: no weekly-plan reads', async () => {
  const client = {
    seriesList: vi.fn(async () => ({ document: { series: [{ document: { series_id: 'old', title: 'Old', status: 'active', schema: 'agenda-series/v1' } }] } })),
    plans: vi.fn(),
    planningContext: vi.fn(),
  };
  renderIndex(client);
  const card = await screen.findByTestId('agenda-card-old');
  expect(within(card).getByText('Weekly plans')).toBeTruthy();
  expect(client.plans).not.toHaveBeenCalled();
  expect(client.planningContext).not.toHaveBeenCalled();
  const [options] = client.seriesList.mock.calls[0];
  expect(options?.signal).toBeInstanceOf(AbortSignal);
});

it('keeps archived series in a collapsed group', async () => {
  const client = { seriesList: vi.fn(async () => ({ document: { series: [
    program('active', 'Active', 'monday'),
    program('old', 'Old', 'monday', { status: 'archived' }),
  ] } })) };
  renderIndex(client);
  await screen.findByTestId('agenda-card-active');
  const toggle = screen.getByTestId('agendas-archived-toggle');
  expect(toggle).toHaveAttribute('aria-expanded', 'false');
  expect(toggle.textContent).toContain('Archived (1)');
  expect(screen.queryByTestId('agenda-card-old')).toBeNull();
  fireEvent.click(toggle);
  expect(toggle).toHaveAttribute('aria-expanded', 'true');
  expect(screen.getByTestId('agenda-card-old')).toHaveAttribute('href', '/admin/content/agendas/old');
});

it('creates a new agenda on the chosen day and opens its planner', async () => {
  const client = {
    seriesList: vi.fn(async () => ({ document: { series: [] } })),
    createSeries: vi.fn(async () => ({ document: { series_id: 'game-night' } })),
  };
  renderIndex(client);
  expect(await screen.findByText('No agendas yet')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'New Agenda' }));
  const dialog = await screen.findByRole('dialog');
  // The day it is created is chosen until another is picked.
  expect(within(dialog).getByRole('textbox', { name: 'Meeting day' })).toHaveValue('Wednesday');
  fireEvent.click(within(dialog).getByRole('button', { name: 'Create' }));
  expect(await within(dialog).findByText('A title is required')).toBeTruthy();
  expect(client.createSeries).not.toHaveBeenCalled();
  fireEvent.change(within(dialog).getByRole('textbox', { name: 'Title' }), { target: { value: ' Game Night ' } });
  fireEvent.click(within(dialog).getByRole('textbox', { name: 'Meeting day' }));
  fireEvent.click(await within(dialog).findByRole('option', { name: 'Friday' }));
  await act(async () => {
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create' }));
  });
  expect(client.createSeries).toHaveBeenCalledWith({ title: 'Game Night', meeting_day: 'friday' });
  await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/admin/content/agendas/game-night'));
});

it('shows a refused create in the dialog', async () => {
  const client = {
    seriesList: vi.fn(async () => ({ document: { series: [] } })),
    createSeries: vi.fn(async () => { throw new Error('A series with this id already exists'); }),
  };
  renderIndex(client);
  fireEvent.click(await screen.findByRole('button', { name: 'New Agenda' }));
  const dialog = await screen.findByRole('dialog');
  fireEvent.change(within(dialog).getByRole('textbox', { name: 'Title' }), { target: { value: 'Taken' } });
  await act(async () => {
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create' }));
  });
  expect(await within(dialog).findByText('A series with this id already exists')).toBeTruthy();
});

it('does not publish a list that arrives after leaving', async () => {
  const list = Promise.withResolvers();
  const client = { seriesList: vi.fn(() => list.promise) };
  const view = render(<MantineProvider env="test"><MemoryRouter><AgendasIndex client={client} now={NOW} /></MemoryRouter></MantineProvider>);
  view.unmount();
  await act(async () => {
    list.resolve({ document: { series: [program('late', 'Late', 'monday')] } });
  });
  expect(client.seriesList).toHaveBeenCalledTimes(1);
});
