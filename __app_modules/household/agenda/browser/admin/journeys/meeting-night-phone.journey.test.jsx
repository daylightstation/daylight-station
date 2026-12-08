// Journey: on meeting night, on a phone. Tonight shows with no clicks; one
// tap and a pick change it; a page thrown away with the change unsent gets
// it back when opened again.
import { describe, expect, it, vi } from 'vitest';
import {
  cardIn, cellAt, cellShows, clickCounter, columnKeys, enter, memoryStorage, narrowScreen, pick, recordingLog,
  renderPlanner, screen, searchInput, waitFor, waitForTable,
} from './harness.jsx';
import { createFakeServer } from './fakeServer.js';
import { eveningSeries } from './fixtures.js';
import { sentCommands, useJourneySetup } from './journeySetup.js';

vi.mock('../../../../../../__capabilities/content-catalog/browser/admin/CapabilityWarning.jsx', () => ({
  CapabilityWarning: () => null,
}));

useJourneySetup();

const TONIGHT = '2026-01-04';

describe('meeting night on a phone', () => {
  it('shows tonight with no clicks, and one tap and a pick change it', async () => {
    narrowScreen();
    const { client } = renderPlanner({ fixture: eveningSeries() });
    await waitForTable();
    const clicks = clickCounter();
    expect(columnKeys()).toEqual([TONIGHT]);
    expect(screen.getAllByText('Tonight').length).toBeGreaterThan(0);
    await clicks.click(await cardIn(cellAt(TONIGHT, 'Opening song')));
    const input = await searchInput(cellAt(TONIGHT, 'Opening song'));
    await pick(input, 'River Song');
    enter(input);
    await cellShows(TONIGHT, 'Opening song', 'River Song');
    expect(clicks.count).toBe(1);
    await waitFor(() => {
      expect(sentCommands(client)).toEqual([
        expect.objectContaining({ type: 'set-cell', row: 'opening', date: TONIGHT }),
      ]);
    });
  });

  it('a page thrown away with a change unsent gets it back when opened again', async () => {
    narrowScreen();
    const storage = memoryStorage();
    const server = createFakeServer(eveningSeries());
    const first = recordingLog();
    const view = renderPlanner({ server, storage, log: first.log });
    await waitForTable();
    server.offline = true;
    await clickCounter().click(await cardIn(cellAt(TONIGHT, 'Opening song')));
    const input = await searchInput(cellAt(TONIGHT, 'Opening song'));
    await pick(input, 'River Song');
    enter(input);
    await cellShows(TONIGHT, 'Opening song', 'River Song');
    window.dispatchEvent(new Event('pagehide'));
    expect(first.names()).toContain('agenda.editor.abandoned_dirty');
    // The logs name the phone layout.
    const surfaces = first.events.filter((entry) => entry.data?.surface).map((entry) => entry.data.surface);
    expect(surfaces.length).toBeGreaterThan(0);
    expect(new Set(surfaces)).toEqual(new Set(['narrow']));
    view.unmount();

    server.offline = false;
    const second = recordingLog();
    renderPlanner({ server, storage, log: second.log });
    await waitForTable();
    await waitFor(() => expect(second.names()).toContain('agenda.editor.draft_restored'));
    await cellShows(TONIGHT, 'Opening song', 'River Song');
    // Offline attempts are recorded too: one change, however many tries.
    const opIds = new Set(sentCommands(server).map((command) => command.op_id));
    expect(opIds.size).toBe(1);
    await waitFor(() => expect(server.program().rows.opening.cells[TONIGHT].input).toBe('src:song/3'));
  });
});
