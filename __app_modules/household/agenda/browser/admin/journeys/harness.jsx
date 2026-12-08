// harness.jsx — renders the planner (AgendaTable) over the in-memory fake
// server, for the journey tests. Clicks are counted through `click`; typing
// and Enter in the picker are not clicks (spec section 4).
import React from 'react';
import { MantineProvider } from '@mantine/core';
import { Notifications } from '@mantine/notifications';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { vi } from 'vitest';
import AgendaTable from '../AgendaTable.jsx';
import { createFakeServer } from './fakeServer.js';

/** Titles for invented content ids, served as the content catalog's info answers. */
export const TITLES = {
  'src:song/1': 'Morning Light',
  'src:song/2': 'Evening Song',
  'src:song/3': 'River Song',
  'src:song/9': 'Old Favourite',
  'src:episode/1': 'Episode One',
  'src:episode/2': 'Episode Two',
  'src:episode/3': 'Episode Three',
  'src:film/1': 'A Winter Film',
  'src:item/1': 'Item One',
  'src:item/7': 'Item Seven',
};

export function memoryStorage() {
  const values = new Map();
  return {
    values,
    getItem: (key) => (values.has(key) ? values.get(key) : null),
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: (key) => values.delete(key),
  };
}

/** Answer the content catalog's info reads with TITLES; searches find nothing. */
export function stubCatalog() {
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
    const path = new URL(String(url), location.origin).pathname;
    const match = path.match(/^\/api\/v1\/info\/([^/]+)\/(.*)$/);
    if (match) {
      const id = `${decodeURIComponent(match[1])}:${decodeURIComponent(match[2])}`;
      return Response.json({ title: TITLES[id] || 'Something else' });
    }
    return Response.json({ items: [] });
  });
}

/** A phone: the table's narrow layout. */
export function narrowScreen() {
  return vi.spyOn(window, 'matchMedia').mockImplementation((query) => ({
    matches: query.includes('max-width: 700px'),
    media: query,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  }));
}

export function recordingLog() {
  const events = [];
  const record = (level) => (event, data) => events.push({ level, event, data });
  const log = { info: record('info'), warn: record('warn'), error: record('error'), debug: () => {} };
  return { events, log, names: () => events.map((entry) => entry.event) };
}

/** Pointer clicks, counted. */
export function clickCounter() {
  const counter = { count: 0 };
  counter.click = async (element) => {
    counter.count += 1;
    fireEvent.click(element);
  };
  return counter;
}

export function renderPlanner({
  fixture, server, storage = memoryStorage(), log = recordingLog().log, path, editors,
} = {}) {
  const client = server || createFakeServer(fixture);
  const seriesId = client.program().series_id;
  const entry = path || `/admin/content/agendas/${seriesId}`;
  const view = render(
    <MantineProvider env="test">
      <Notifications />
      <MemoryRouter initialEntries={[entry]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <Routes>
          <Route
            path="/admin/content/agendas/:seriesId"
            element={<AgendaTable client={client} storage={storage} log={log} editors={editors} />}
          />
        </Routes>
      </MemoryRouter>
    </MantineProvider>,
  );
  return { ...view, client, storage };
}

/* ---------- reading and driving the table ---------- */

export function columnKeys() {
  const headings = [...document.querySelectorAll('[data-column-heading]')];
  return headings.map((node) => node.getAttribute('data-column-heading'));
}

export function rowIndexOf(label) {
  const rows = [...document.querySelectorAll('.item-row')];
  return rows.findIndex((row) => within(row).queryByText(label, { selector: '.col-label *' }));
}

export function cellAt(date, label) {
  const index = rowIndexOf(label);
  return document.querySelectorAll(`[data-column="${date}"]`)[index];
}

export async function waitForTable() {
  await screen.findAllByTestId('column-heading');
}

export function searchInput(cell) {
  return within(cell).findByLabelText('Search content...');
}

/** Type a content id into an open cell and press Enter (not a click). */
export async function typeAndEnter(input, value) {
  fireEvent.change(input, { target: { value } });
  fireEvent.keyDown(input, { key: 'Enter', code: 'Enter' });
}

/** Tab out of an open cell (not a click): the next date on the row opens. */
export async function tab(input) {
  await act(async () => {
    fireEvent.keyDown(input, { key: 'Tab', code: 'Tab' });
  });
}

export function cardIn(cell) {
  return within(cell).findByRole('button', { name: /^Change / });
}

export async function cellShows(date, label, title) {
  await waitFor(() => expect(within(cellAt(date, label)).getByText(title)).toBeTruthy());
}

export { screen, waitFor, within, act, fireEvent };
