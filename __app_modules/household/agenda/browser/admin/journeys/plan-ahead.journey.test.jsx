// Journey 4.1: plan six weeks along a row. Target: 1 click, then pick + Tab six times.
import { describe, expect, it, vi } from 'vitest';
import {
  cardIn, cellAt, cellShows, clickCounter, renderPlanner, searchInput, tab, pick, waitFor, waitForTable,
} from './harness.jsx';
import { eveningSeries, midweekSeries } from './fixtures.js';
import { sentCommands, useJourneySetup } from './journeySetup.js';

vi.mock('../../../../../../__capabilities/content-catalog/browser/admin/CapabilityWarning.jsx', () => ({
  CapabilityWarning: () => null,
}));

useJourneySetup();

const CASES = [
  {
    name: 'a series that meets on the first day of the week',
    fixture: eveningSeries,
    row: 'Opening song',
    dates: ['2026-01-11', '2026-01-18', '2026-01-25', '2026-02-01', '2026-02-08', '2026-02-15'],
    values: ['src:song/2', 'src:song/3', 'src:song/9', 'src:item/1', 'src:item/7', 'src:film/1'],
    titles: ['Evening Song', 'River Song', 'Old Favourite', 'Item One', 'Item Seven', 'A Winter Film'],
  },
  {
    name: 'a series that meets mid-week, with other rows',
    fixture: midweekSeries,
    row: 'Reading',
    dates: ['2026-01-14', '2026-01-21', '2026-01-28', '2026-02-04', '2026-02-11', '2026-02-18'],
    values: ['src:song/2', 'src:song/3', 'src:song/9', 'src:item/1', 'src:item/7', 'src:film/1'],
    titles: ['Evening Song', 'River Song', 'Old Favourite', 'Item One', 'Item Seven', 'A Winter Film'],
  },
];

describe('plan ahead along a row', () => {
  for (const journey of CASES) {
    it(journey.name, async () => {
      const { client } = renderPlanner({ fixture: journey.fixture() });
      await waitForTable();
      const clicks = clickCounter();
      await clicks.click(await cardIn(cellAt(journey.dates[0], journey.row)));
      for (const [index, date] of journey.dates.entries()) {
        const input = await searchInput(cellAt(date, journey.row));
        await pick(input, journey.titles[index]);
        await tab(input);
      }
      for (const [index, date] of journey.dates.entries()) {
        await cellShows(date, journey.row, journey.titles[index]);
      }
      expect(clicks.count).toBe(1);
      await waitFor(() => {
        const cells = sentCommands(client).filter((command) => command.type === 'set-cell');
        expect(cells.map((command) => [command.date, command.value.input]))
          .toEqual(journey.dates.map((date, index) => [date, journey.values[index]]));
      });
    });
  }
});
