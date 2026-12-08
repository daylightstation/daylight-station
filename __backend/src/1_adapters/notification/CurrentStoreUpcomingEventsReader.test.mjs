import { describe, it, expect, vi } from 'vitest';
import { CurrentStoreUpcomingEventsReader } from './CurrentStoreUpcomingEventsReader.mjs';

describe('CurrentStoreUpcomingEventsReader', () => {
  it('reads the calendar the harvester saved for the user', async () => {
    const loadCurrent = vi.fn(async () => [
      { id: 'a', summary: 'Dentist', startDateTime: '2026-12-07T18:04:00-08:00', allday: false, location: 'Main St', calendarId: 'kim@example.com', calendarPrimary: true },
      { id: 'b', summary: 'Holiday', startDateTime: '2026-12-08', startDate: '2026-12-08', allday: true },
    ]);
    const reader = new CurrentStoreUpcomingEventsReader({ loadCurrent });
    expect(await reader.upcoming('kim')).toEqual([
      { id: 'a', summary: 'Dentist', start: '2026-12-07T18:04:00-08:00', allDay: false, location: 'Main St', calendarId: 'kim@example.com', calendarPrimary: true },
      { id: 'b', summary: 'Holiday', start: '2026-12-08', allDay: true, location: null, calendarId: null, calendarPrimary: false },
    ]);
    expect(loadCurrent).toHaveBeenCalledWith('kim', 'calendar');
  });
  it('nothing saved, or not a list: no events', async () => {
    expect(await new CurrentStoreUpcomingEventsReader({ loadCurrent: () => null }).upcoming('kim')).toEqual([]);
    expect(await new CurrentStoreUpcomingEventsReader({ loadCurrent: () => ({}) }).upcoming('kim')).toEqual([]);
  });
  it('drops an entry with no id or no start', async () => {
    const reader = new CurrentStoreUpcomingEventsReader({ loadCurrent: () => [{ summary: 'x', startDateTime: '2026-12-07T18:00:00Z' }, { id: 'c' }] });
    expect(await reader.upcoming('kim')).toEqual([]);
  });
});
