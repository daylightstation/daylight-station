// Journey: add something to the list from tonight on. Target: 1 click + a pick.
import { describe, expect, it, vi } from 'vitest';
import {
  cellShows, clickCounter, pick, renderPlanner, rowIndexOf, screen, searchInput, waitFor, waitForTable,
} from './harness.jsx';
import { eveningSeries } from './fixtures.js';
import { sentCommands, useJourneySetup } from './journeySetup.js';

vi.mock('../../../../../../__capabilities/content-catalog/browser/admin/CapabilityWarning.jsx', () => ({
  CapabilityWarning: () => null,
}));

useJourneySetup();

describe('add a row', () => {
  it('a pick in the empty last row adds the row tonight and on the dates after', async () => {
    const { client } = renderPlanner({ fixture: eveningSeries() });
    await waitForTable();
    const clicks = clickCounter();
    await clicks.click(screen.getByRole('button', { name: 'Add a row on Tonight' }));
    const where = document.querySelector('.item-row.empty-row [data-current]');
    await pick(await searchInput(where), 'A Winter Film');
    const { fireEvent } = await import('@testing-library/react');
    fireEvent.keyDown(where.querySelector('input'), { key: 'Enter', code: 'Enter' });
    expect(clicks.count).toBe(1);
    await waitFor(() => expect(rowIndexOf('A Winter Film')).toBeGreaterThanOrEqual(0));
    await cellShows('2026-01-04', 'A Winter Film', 'A Winter Film');
    await cellShows('2026-01-18', 'A Winter Film', 'A Winter Film');
    await waitFor(() => {
      expect(sentCommands(client)).toEqual([expect.objectContaining({
        type: 'add-row',
        section: 'main',
        date: '2026-01-04',
        row: expect.objectContaining({ title: 'A Winter Film' }),
      })]);
    });
  });
});
