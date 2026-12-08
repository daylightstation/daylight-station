// Journey: leave a row out on one date. Target: 1 click; only that date is off.
import { describe, expect, it, vi } from 'vitest';
import { cellAt, clickCounter, renderPlanner, waitFor, waitForTable, within } from './harness.jsx';
import { eveningSeries } from './fixtures.js';
import { sentCommands, useJourneySetup } from './journeySetup.js';

vi.mock('../../../../../../__capabilities/content-catalog/browser/admin/CapabilityWarning.jsx', () => ({
  CapabilityWarning: () => null,
}));

useJourneySetup();

const DATES = ['2026-01-04', '2026-01-11', '2026-01-18', '2026-01-25'];

function checkboxIn(date) {
  return within(cellAt(date, 'Review')).getByRole('checkbox');
}

describe('uncheck one week', () => {
  it('one click turns the row off on that date only', async () => {
    const { client } = renderPlanner({ fixture: eveningSeries() });
    await waitForTable();
    const clicks = clickCounter();
    await clicks.click(checkboxIn('2026-01-11'));
    expect(clicks.count).toBe(1);
    await waitFor(() => expect(checkboxIn('2026-01-11')).not.toBeChecked());
    for (const date of DATES.filter((other) => other !== '2026-01-11')) {
      expect(checkboxIn(date)).toBeChecked();
    }
    await waitFor(() => {
      expect(sentCommands(client)).toEqual([
        expect.objectContaining({ type: 'set-cell-on', row: 'review', date: '2026-01-11', on: false }),
      ]);
    });
    await waitFor(() => expect(checkboxIn('2026-01-11')).not.toBeChecked());
    expect(checkboxIn('2026-01-18')).toBeChecked();
  });
});
