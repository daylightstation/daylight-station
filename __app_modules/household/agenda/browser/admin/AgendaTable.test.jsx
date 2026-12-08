import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  cardIn, cellAt, cellShows, clickCounter, memoryStorage, recordingLog, renderPlanner, screen, searchInput,
  stubCatalog, typeAndEnter, waitFor, waitForTable, fireEvent, within, expectOwnerWords, pick, enter,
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

  it('a refused change is named in the header until dismissed, with no Retry and never "Saved"', async () => {
    const server = createFakeServer(eveningSeries());
    server.commands = async () => {
      throw Object.assign(new Error('Server internals'), { status: 409, code: 'held_occurrence' });
    };
    renderPlanner({ server });
    await waitForTable();
    const clicks = clickCounter();
    await clicks.click(await cardIn(cellAt('2026-01-11', 'Opening song')));
    const refusedInput = await searchInput(cellAt('2026-01-11', 'Opening song'));
    await pick(refusedInput, 'Evening Song');
    enter(refusedInput);
    await waitFor(() => expect(screen.getByTestId('save-state').textContent).toMatch(/Opening song/));
    const header = screen.getByTestId('save-state').textContent;
    expect(header).toMatch(/already been held/);
    expect(header).not.toMatch(/Saved/);
    expectOwnerWords({ also: ['Server internals'] });
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
    // Nothing was saved, so there is nothing to undo.
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull(), { timeout: 200 });
    await clicks.click(screen.getByRole('button', { name: 'Dismiss' }));
    await waitFor(() => expect(screen.getByTestId('save-state').textContent).toMatch(/^Saved/));
  });

  it('an undo dropped with its refused change stops masking the cell', async () => {
    const server = createFakeServer(eveningSeries());
    const commands = server.commands.bind(server);
    let release;
    server.commands = async () => {
      await new Promise((resolve) => {
        release = resolve;
      });
      throw Object.assign(new Error('x'), { status: 409, code: 'held_occurrence' });
    };
    renderPlanner({ server });
    await waitForTable();
    const clicks = clickCounter();
    await clicks.click(await cardIn(cellAt('2026-01-11', 'Opening song')));
    const input = await searchInput(cellAt('2026-01-11', 'Opening song'));
    await pick(input, 'Evening Song');
    enter(input);
    await waitFor(() => expect(release).toBeTypeOf('function'));
    // Undo while the change is still on its way; then the change is refused.
    await clicks.click(await screen.findByRole('button', { name: 'Undo' }));
    release();
    await screen.findByRole('button', { name: 'Dismiss' });
    // Someone else sets that cell; the next read shows it.
    const value = { input: 'src:song/3' };
    await commands('x', [{ op_id: 'elsewhere', type: 'set-cell', row: 'opening', date: '2026-01-11', value }]);
    document.dispatchEvent(new Event('visibilitychange'));
    await cellShows('2026-01-11', 'Opening song', 'River Song');
  });

  it('with a refusal showing, a later change that waits for sign-in says so too', async () => {
    const server = createFakeServer(eveningSeries());
    let refuse = true;
    server.commands = async () => {
      if (refuse) {
        throw Object.assign(new Error('x'), { status: 409, code: 'held_occurrence' });
      }
      throw Object.assign(new Error('x'), { status: 401, code: 'authorization_denied' });
    };
    renderPlanner({ server });
    await waitForTable();
    const clicks = clickCounter();
    await clicks.click(await cardIn(cellAt('2026-01-11', 'Opening song')));
    const first = await searchInput(cellAt('2026-01-11', 'Opening song'));
    await pick(first, 'Evening Song');
    enter(first);
    await screen.findByRole('button', { name: 'Dismiss' });
    refuse = false;
    await clicks.click(await cardIn(cellAt('2026-01-18', 'Opening song')));
    const second = await searchInput(cellAt('2026-01-18', 'Opening song'));
    await pick(second, 'River Song');
    enter(second);
    expect(await screen.findByText('Sign in again to save')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Dismiss' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeTruthy();
  });

  it('a change that cannot reach the server waits, with Retry; signed out, it asks to sign in', async () => {
    const server = createFakeServer(eveningSeries());
    const commands = server.commands;
    let status = 403;
    server.commands = async (...args) => {
      if (status) {
        throw Object.assign(new Error('x'), { status, code: 'authorization_denied' });
      }
      return commands(...args);
    };
    renderPlanner({ server });
    await waitForTable();
    const clicks = clickCounter();
    await clicks.click(await cardIn(cellAt('2026-01-11', 'Opening song')));
    const waitingInput = await searchInput(cellAt('2026-01-11', 'Opening song'));
    await pick(waitingInput, 'Evening Song');
    enter(waitingInput);
    await waitFor(() => expect(screen.getByTestId('save-state').textContent).toMatch(/Sign in again to save/));
    status = null;
    await clicks.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(screen.getByTestId('save-state').textContent).toMatch(/^Saved/));
    expect(server.program().rows.opening.cells['2026-01-11']).toEqual({ input: 'src:song/2' });
  });

  it('a value that cannot be played is marked as soon as it is chosen', async () => {
    renderPlanner({ fixture: eveningSeries() });
    await waitForTable();
    const clicks = clickCounter();
    await clicks.click(await cardIn(cellAt('2026-01-11', 'Opening song')));
    await typeAndEnter(await searchInput(cellAt('2026-01-11', 'Opening song')), 'src:gone/1');
    const cell = cellAt('2026-01-11', 'Opening song');
    expect(await within(cell).findByLabelText("This can't be played any more. Choose another.")).toBeTruthy();
    // The id is never on the card, nor in any tooltip but after the plain sentence.
    expect(cell.textContent).toContain('Not found');
    expect(cell.textContent).not.toContain('gone');
    const titles = [...cell.querySelectorAll('[title]')].map((element) => element.getAttribute('title'));
    expect(titles.filter((title) => title.includes('gone'))).toEqual(['This could not be found. src:gone/1']);
  });

  it('a cell the server marks as gone says so', async () => {
    const server = createFakeServer({ ...eveningSeries(), unplayable: ['src:song/1'] });
    renderPlanner({ server });
    await waitForTable();
    const marked = screen.getAllByLabelText("This can't be played any more. Choose another.");
    expect(marked.length).toBeGreaterThan(0);
  });

  it('says "Not saved on this device" when the browser keeps no copy', async () => {
    const storage = { getItem: () => null, setItem: () => { throw new Error('quota'); }, removeItem: () => {} };
    renderPlanner({ fixture: eveningSeries(), storage });
    await waitForTable();
    const clicks = clickCounter();
    await clicks.click(await cardIn(cellAt('2026-01-11', 'Opening song')));
    const input = await searchInput(cellAt('2026-01-11', 'Opening song'));
    await pick(input, 'Evening Song');
    enter(input);
    expect(await screen.findByText('Not saved on this device')).toBeTruthy();
  });

  it('a slow read answered after a newer one does not put old values back', async () => {
    const server = createFakeServer(eveningSeries());
    const table = server.table;
    let calls = 0;
    let releaseSlow;
    server.table = async (...args) => {
      calls += 1;
      const answer = await table(...args);
      if (calls === 2) {
        await new Promise((resolve) => {
          releaseSlow = resolve;
        });
      }
      return answer;
    };
    renderPlanner({ server });
    await waitForTable();
    await cellShows('2026-01-11', 'Opening song', 'Morning Light');
    document.dispatchEvent(new Event('visibilitychange'));
    await waitFor(() => expect(releaseSlow).toBeTypeOf('function'));
    const value = { input: 'src:song/2' };
    const op = { op_id: 'elsewhere', type: 'set-cell', row: 'opening', date: '2026-01-11', value };
    await server.commands('x', [op]);
    document.dispatchEvent(new Event('visibilitychange'));
    await cellShows('2026-01-11', 'Opening song', 'Evening Song');
    releaseSlow();
    await new Promise((resolve) => setTimeout(resolve, 50));
    await cellShows('2026-01-11', 'Opening song', 'Evening Song');
  });

  it('Undo shows the old value at once, before the server answers', async () => {
    const server = createFakeServer(eveningSeries());
    const undo = server.undo;
    let release;
    server.undo = async (...args) => {
      await new Promise((resolve) => {
        release = resolve;
      });
      return undo(...args);
    };
    renderPlanner({ server });
    await waitForTable();
    const clicks = clickCounter();
    await clicks.click(await cardIn(cellAt('2026-01-11', 'Opening song')));
    const input = await searchInput(cellAt('2026-01-11', 'Opening song'));
    await pick(input, 'Evening Song');
    enter(input);
    await waitFor(() => expect(server.program().rows.opening.cells?.['2026-01-11']).toBeTruthy());
    // The table has read the change back from the server before Undo.
    document.dispatchEvent(new Event('visibilitychange'));
    await new Promise((resolve) => setTimeout(resolve, 50));
    await clicks.click(await screen.findByRole('button', { name: 'Undo' }));
    await cellShows('2026-01-11', 'Opening song', 'Morning Light');
    expect(release).toBeTypeOf('function');
    release();
    await waitFor(() => expect(server.program().rows.opening.cells?.['2026-01-11']).toBeUndefined());
  });

  it('shows no system word, id or ISO date', async () => {
    renderPlanner({ fixture: eveningSeries() });
    await waitForTable();
    await cellShows('2026-01-04', 'Opening song', 'Morning Light');
    expectOwnerWords();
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
