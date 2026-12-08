import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  cardIn, cellAt, cellShows, clickCounter, memoryStorage, recordingLog, renderPlanner, screen, searchInput,
  stubCatalog, typeAndEnter, waitFor, waitForTable, fireEvent, within,
} from './journeys/harness.jsx';
import { createFakeServer } from './journeys/fakeServer.js';
import { eveningSeries } from './journeys/fixtures.js';
import { outboxKey } from './programOutbox.js';

vi.mock('../../../../../__capabilities/content-catalog/browser/admin/CapabilityWarning.jsx', () => ({
  CapabilityWarning: () => null,
}));
vi.mock('../../../../../__capabilities/content-catalog/browser/admin/ImagePickerModal.jsx', () => ({
  default: () => null,
}));

beforeEach(() => {
  stubCatalog();
});

afterEach(() => {
  vi.restoreAllMocks();
});

// Standard (b): none of the model's words on screen.
const SYSTEM_WORDS = /\b(draft|publish|plan|revision|snapshot|roster|occurrence|program|repeat|rotate)\w*/i;

describe('AgendaTable', () => {
  it('renders the list table with a column per meeting date, tonight marked', async () => {
    renderPlanner({ fixture: eveningSeries() });
    await waitForTable();
    expect(document.querySelector('.lists-view.has-columns')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Family Night' })).toBeTruthy();
    const tonight = document.querySelector('[data-column-heading="2026-01-04"]');
    expect(tonight.textContent).toContain('Tonight');
    expect(tonight.hasAttribute('data-current')).toBe(true);
    await cellShows('2026-01-04', 'Opening song', 'Morning Light');
  });

  it('reads the table once on opening, not again on every render', async () => {
    const { client } = renderPlanner({ fixture: eveningSeries() });
    await waitForTable();
    await new Promise((resolve) => setTimeout(resolve, 300));
    const reads = client.requests.filter(([kind]) => kind === 'table');
    expect(reads.length).toBe(1);
  });

  it('shows a pick before the server has answered', async () => {
    const server = createFakeServer(eveningSeries());
    let release;
    const gate = new Promise((resolve) => {
      release = resolve;
    });
    const commands = server.commands;
    server.commands = async (...args) => {
      await gate;
      return commands(...args);
    };
    renderPlanner({ server });
    await waitForTable();
    const clicks = clickCounter();
    await clicks.click(await cardIn(cellAt('2026-01-11', 'Opening song')));
    const input = await searchInput(cellAt('2026-01-11', 'Opening song'));
    await typeAndEnter(input, 'src:song/2');
    await cellShows('2026-01-11', 'Opening song', 'Evening Song');
    expect(screen.getByTestId('save-state').textContent).toMatch(/Saving/);
    release();
    await waitFor(() => expect(screen.getByTestId('save-state').textContent).toMatch(/^Saved/));
    expect(server.program().rows.opening.cells['2026-01-11']).toEqual({ input: 'src:song/2' });
  });

  it('a restored outbox is sent and shows "Restored 1 change"', async () => {
    const storage = memoryStorage();
    const queued = [{
      command: {
        op_id: 'op-left', type: 'set-cell', row: 'opening', date: '2026-01-18', value: { input: 'src:song/3' },
      },
      queuedAt: Date.parse('2026-01-04T13:27:00Z'),
    }];
    storage.setItem(outboxKey('series-a'), JSON.stringify(queued));
    const { log, names } = recordingLog();
    const { client } = renderPlanner({ fixture: eveningSeries(), storage, log });
    expect(await screen.findByText(/Restored 1 change from/)).toBeTruthy();
    await cellShows('2026-01-18', 'Opening song', 'River Song');
    await waitFor(() => expect(client.program().rows.opening.cells['2026-01-18']).toEqual({ input: 'src:song/3' }));
    expect(names()).toContain('agenda.editor.draft_restored');
  });

  it('a change offers Undo, and Undo puts the old value back', async () => {
    const { client } = renderPlanner({ fixture: eveningSeries() });
    await waitForTable();
    const clicks = clickCounter();
    await clicks.click(await cardIn(cellAt('2026-01-11', 'Opening song')));
    await typeAndEnter(await searchInput(cellAt('2026-01-11', 'Opening song')), 'src:song/2');
    await waitFor(() => expect(client.program().rows.opening.cells?.['2026-01-11']).toBeTruthy());
    await clicks.click(await screen.findByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(client.program().rows.opening.cells?.['2026-01-11']).toBeUndefined());
    await cellShows('2026-01-11', 'Opening song', 'Morning Light');
  });

  it('shows no system word, id or ISO date', async () => {
    renderPlanner({ fixture: eveningSeries() });
    await waitForTable();
    await cellShows('2026-01-04', 'Opening song', 'Morning Light');
    const text = document.body.textContent;
    expect(text).not.toMatch(SYSTEM_WORDS);
    expect(text).not.toMatch(/\d{4}-\d\d-\d\d/);
    expect(text).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-/);
    expect(text).not.toMatch(/src:|app:/);
  });

  it('the row ⋮ has "This week only": the row is on for the date planned and no other', async () => {
    const { client } = renderPlanner({ fixture: eveningSeries() });
    await waitForTable();
    const gameRow = cellAt('2026-01-04', 'Game').closest('.item-row');
    fireEvent.click(within(gameRow).getByRole('button', { name: /Actions for Game/ }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'This week only' }));
    await waitFor(() => {
      const sent = client.requests.filter(([kind]) => kind === 'commands').flatMap(([, commands]) => commands);
      expect(sent).toEqual([expect.objectContaining({ type: 'delete-row', row: 'game', date: '2026-01-11' })]);
    });
    await waitFor(() => expect(within(cellAt('2026-01-11', 'Game')).getByRole('checkbox')).not.toBeChecked());
    expect(within(cellAt('2026-01-04', 'Game')).getByRole('checkbox')).toBeChecked();
  });
});
