import { describe, it, expect } from 'vitest';
import { PianoCourseProgramLauncher } from './PianoCourseProgramLauncher.mjs';

const silent = { debug() {}, info() {}, warn() {}, error() {} };
const TODAY = '2026-09-11T18:00:00Z';
const YESTERDAY = '2026-09-10T18:00:00Z';
const clock = () => new Date(Date.parse(TODAY));

const lesson = (overrides = {}) => ({
  id: 'plex:11', unitId: 'plex:11', title: 'Lesson 11', parentId: 'u1', parentTitle: 'Unit 1',
  parentIndex: 1, itemIndex: 1, isReference: false, userWatched: false, userCompletedAt: null, userParts: [],
  ...overrides,
});
const launcher = (items, extra = {}) => new PianoCourseProgramLauncher({
  getPlayableUnits: { execute: async () => ({ ok: true, result: { items, parents: {} } }) },
  timezone: 'UTC', clock, logger: silent, ...extra,
});
const ARGS = { userId: 'test-learner', programInstance: 'plex:1' };

describe('PianoCourseProgramLauncher — a split lesson', () => {
  it('part 1 credited today discharges the day and names the part', async () => {
    const r = await launcher([lesson({ userParts: [{ index: 0, of: 2, creditedAt: TODAY }] })]).status(ARGS);
    expect(r).toMatchObject({ doneToday: true, partOfLesson: { part: 1, of: 2 } });
    expect(r.progressLabel).toMatch(/Lesson 11 \(part 1 of 2\)/);
    expect(r.servedWork).toEqual([{ unitId: 'plex:11', title: 'Lesson 11 (part 1 of 2)' }]);
  });

  it('a part credited yesterday leaves today owed, with the same lesson next', async () => {
    const r = await launcher([lesson({ userParts: [{ index: 0, of: 2, creditedAt: YESTERDAY }] })]).status(ARGS);
    expect(r.doneToday).toBe(false);
    expect(r.nextLesson?.lesson?.title ?? r.progressLabel).toMatch(/Lesson 11/);
  });

  it('finishing the lesson today is the ordinary completion', async () => {
    const r = await launcher([lesson({ userWatched: true, userCompletedAt: TODAY, userParts: [{ index: 0, of: 2, creditedAt: YESTERDAY }] })]).status(ARGS);
    expect(r.doneToday).toBe(true);
    expect(r.partOfLesson).toBeUndefined();
    expect(r.progressLabel).toMatch(/^Done today — Lesson 11 ·/);
  });

  it('a part outranks a parent bypass, like any evidence', async () => {
    const r = await launcher([lesson({ userParts: [{ index: 0, of: 2, creditedAt: TODAY }] })], {
      dayBypasses: { activeFor: async () => ({ decidedBy: 'parent' }) },
    }).status(ARGS);
    expect(r.excused).toBeUndefined();
    expect(r.partOfLesson).toEqual({ part: 1, of: 2 });
  });
});

describe('PianoCourseProgramLauncher — what the next lesson says about its length', () => {
  it('carries its length and the parts already counted', async () => {
    const r = await launcher([lesson({ duration: 863, userParts: [{ index: 0, of: 2, creditedAt: YESTERDAY }] })]).status(ARGS);
    expect(r.nextLesson.lesson).toMatchObject({ durationSec: 863, partsCredited: [0] });
  });
});
