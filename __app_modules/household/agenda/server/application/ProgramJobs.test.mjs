import { describe, it, expect } from 'vitest';
import { ProgramJobs } from './ProgramJobs.mjs';

const calendar = { frequency: 'weekly', timezone: 'UTC', meeting_day: 'wednesday', rollover: '03:00' };
const series = { schema: 'agenda-series/v2', status: 'active', calendar };

function jobsAt(clock) {
  const kept = [];
  const store = {
    listSeriesIds: async () => ['one'],
    readSeries: async () => ({ document: series }),
    listOccurrences: async () => [],
  };
  const service = {
    keepCurrent: async (ids) => {
      kept.push(ids.seriesId);
      return { current: { date: '2026-01-07' }, held: [], written: [] };
    },
  };
  const logger = { info() {}, warn() {}, error() {} };
  const jobs = new ProgramJobs({ householdId: 'h', store, service, clock, logger });
  return { jobs, kept };
}

describe('ProgramJobs', () => {
  it('keeps a series once per rollover day', async () => {
    let now = new Date('2026-01-07T12:00:00Z');
    const { jobs, kept } = jobsAt(() => now);
    await jobs.run('boot');
    await jobs.run('daily');
    expect(kept).toEqual(['one']);
    now = new Date('2026-01-08T02:59:00Z');
    await jobs.run('daily');
    expect(kept).toEqual(['one']);
    now = new Date('2026-01-08T03:01:00Z');
    await jobs.run('daily');
    expect(kept).toEqual(['one', 'one']);
  });
});
