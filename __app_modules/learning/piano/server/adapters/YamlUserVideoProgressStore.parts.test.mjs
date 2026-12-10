import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { YamlUserVideoProgressStore } from './YamlUserVideoProgressStore.mjs';

const USER = 'test-learner';
let root;
let piano;

function configService() {
  return {
    getUserProfile: (id) => (id === USER ? { id } : null),
    getUserDir: (id) => path.join(root, id),
    getHouseholdAppConfig: () => piano,
  };
}
const EXP = { '100': { plexId: '100', source: 'ai', targetNpm: 40, showKey: '7', seasonKey: '70' } };
const practice = (sittingId, practiceNotes, extra = {}) => ({ sittingId, humanNotes: practiceNotes, practiceNotes, playedSec: 500, drillsPassed: 0, checkIns: 0, checkInsAnswered: 0, scaleCheckIns: 0, penalties: {}, ...extra });
const STATE = { lesson: { lengthMin: 17, watchedMin: 8 }, presence: { log: [] }, perMinute: [1], notes: [{ pitch: 60, onsetMs: 0, durMs: 200, velocity: 60 }] };
function fakeJudge(scores = {}) {
  const done = new Map();
  return {
    judge: vi.fn(async ({ userId, sittingId }) => { const r = { score: scores[sittingId] ?? null, source: sittingId in scores ? 'model' : 'fallback' }; done.set(`${userId}|${sittingId}`, r); return r; }),
    peek: vi.fn(({ userId, sittingId }) => done.get(`${userId}|${sittingId}`) ?? null),
  };
}
function make(judge = null) {
  const logger = { info: vi.fn(), warn: vi.fn(), debug: vi.fn(), sampled: vi.fn() };
  const store = new YamlUserVideoProgressStore({ configService: configService(), logger, lessonExpectations: { get: (id) => EXP[String(id).replace(/^plex:/, '')] ?? null }, sittingJudge: judge });
  return { store, logger };
}
async function post(store, args) {
  await store.prepareCredit({ userId: args.userId, plexId: args.plexId, practice: args.practice });
  return store.record(args);
}
const SEVENTEEN_MIN = 17 * 60;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'uvps-parts-'));
  piano = { videos: { completion_threshold_percent: 90, practice: {}, split: { over_minutes: 12 } } };
});
afterEach(() => { fs.rmSync(root, { recursive: true, force: true }); });

describe('progress store: a long lesson split into parts', () => {
  it('part 1 of a 17-minute lesson counts at its 45% mark when the sitting was in good faith', async () => {
    const { store, logger } = make(fakeJudge({ s1: 8 }));
    const e = await post(store, { userId: USER, plexId: '100', percent: 46, duration: SEVENTEEN_MIN, engaged: true, practice: practice('s1', 40, { goodFaith: STATE }) });
    expect(e.completedAt).toBeNull();
    expect(e.parts).toEqual([expect.objectContaining({ index: 0, of: 2, score: 8, source: 'model' })]);
    expect(e.parts[0].creditedAt).toBeTruthy();
    expect(logger.info).toHaveBeenCalledWith('piano.lesson-part.credited', expect.objectContaining({ part: 1, of: 2 }));
  });

  it('short of the mark, nothing is credited', async () => {
    const { store } = make(fakeJudge({ s1: 8 }));
    const e = await post(store, { userId: USER, plexId: '100', percent: 40, duration: SEVENTEEN_MIN, engaged: true, practice: practice('s1', 40, { goodFaith: STATE }) });
    expect(e.parts).toBeUndefined();
  });

  it('a part judged below the pass score is not credited and deals no warm-up', async () => {
    const { store, logger } = make(fakeJudge({ s1: 2 }));
    const e = await post(store, { userId: USER, plexId: '100', percent: 50, duration: SEVENTEEN_MIN, engaged: true, practice: practice('s1', 3, { goodFaith: STATE }) });
    expect(e.parts).toBeUndefined();
    expect(e.credit).toBeUndefined();
    expect(e.practice.rotation ?? 0).toBe(0);
    expect(logger.info).toHaveBeenCalledWith('piano.lesson-part.not-credited', expect.objectContaining({ outcome: 'drill-owed' }));
  });

  it('a part is credited once; finishing the lesson the next sitting credits the whole lesson', async () => {
    const { store } = make(fakeJudge({ s1: 8, s2: 8 }));
    await post(store, { userId: USER, plexId: '100', percent: 50, duration: SEVENTEEN_MIN, engaged: true, practice: practice('s1', 40, { goodFaith: STATE }) });
    const again = await post(store, { userId: USER, plexId: '100', percent: 60, duration: SEVENTEEN_MIN, engaged: true, practice: practice('s2', 40) });
    expect(again.parts).toHaveLength(1);
    const done = await post(store, { userId: USER, plexId: '100', percent: 98, duration: SEVENTEEN_MIN, engaged: true, practice: practice('s2', 60, { goodFaith: STATE }) });
    expect(done.completedAt).toBeTruthy();
    expect(done.parts).toHaveLength(1);
  });

  it('without the split setting, or for a short lesson, there are no parts', async () => {
    delete piano.videos.split;
    const a = make(fakeJudge({ s1: 8 }));
    expect((await post(a.store, { userId: USER, plexId: '100', percent: 50, duration: SEVENTEEN_MIN, engaged: true, practice: practice('s1', 40, { goodFaith: STATE }) })).parts).toBeUndefined();
    piano.videos.split = { over_minutes: 12 };
    fs.rmSync(path.join(root, USER), { recursive: true, force: true });
    const b = make(fakeJudge({ s1: 8 }));
    expect((await post(b.store, { userId: USER, plexId: '100', percent: 50, duration: 600, engaged: true, practice: practice('s1', 40, { goodFaith: STATE }) })).parts).toBeUndefined();
  });

  it('enrich exposes the credited parts', async () => {
    const { store } = make(fakeJudge({ s1: 8 }));
    await post(store, { userId: USER, plexId: '100', percent: 50, duration: SEVENTEEN_MIN, engaged: true, practice: practice('s1', 40, { goodFaith: STATE }) });
    const [item] = store.enrich([{ id: 'plex:100', plex: '100' }], USER);
    expect(item.userWatched).toBe(false);
    expect(item.userParts).toEqual([expect.objectContaining({ index: 0, of: 2 })]);
  });
});
