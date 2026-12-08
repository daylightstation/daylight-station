// Journey: show something else one week, and the run carries on in order.
// Target: 1 click + a pick; the dates after go on in sequence from where the
// run was (the episode set aside plays next), never jumping past the pick.
import { describe, expect, it, vi } from 'vitest';
import {
  cardIn, cellAt, cellShows, clickCounter, enter, pick, renderPlanner, searchInput, waitFor, waitForTable,
} from './harness.jsx';
import { eveningSeries } from './fixtures.js';
import { sentCommands, useJourneySetup } from './journeySetup.js';

vi.mock('../../../../../../__capabilities/content-catalog/browser/admin/CapabilityWarning.jsx', () => ({
  CapabilityWarning: () => null,
}));

useJourneySetup();

describe('one week swap', () => {
  it('a different episode on one date: the run picks up where it was on the next date', async () => {
    const { client } = renderPlanner({ fixture: eveningSeries() });
    await waitForTable();
    await cellShows('2026-01-11', 'Story', 'Episode Three');
    await cellShows('2026-01-18', 'Story', 'Episode Four');
    const clicks = clickCounter();
    await clicks.click(await cardIn(cellAt('2026-01-11', 'Story')));
    const input = await searchInput(cellAt('2026-01-11', 'Story'));
    await pick(input, 'Episode Five');
    enter(input);
    await cellShows('2026-01-11', 'Story', 'Episode Five');
    await cellShows('2026-01-18', 'Story', 'Episode Three');
    await cellShows('2026-01-25', 'Story', 'Episode Four');
    expect(clicks.count).toBe(1);
    await waitFor(() => {
      expect(sentCommands(client)).toEqual([expect.objectContaining({
        type: 'set-cell',
        row: 'story',
        date: '2026-01-11',
        value: expect.objectContaining({ input: 'src:episode/5', once: true }),
      })]);
    });
    await cellShows('2026-01-18', 'Story', 'Episode Three');
  });
});
