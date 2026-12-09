// @vitest-environment node
import { describe, it, expect, vi } from 'vitest';
import { PrereaderCardSequence } from './PrereaderCardSequence.mjs';
import { ResolvePersonalCard } from './usecases/ResolvePersonalCard.mjs';
import { makePrintAgendaHandler } from './workflows/LearnerCardActions.mjs';

const WEEKDAYS = { daysOfWeek: [1, 2, 3, 4, 5] };
const PLAN = [
  { programId: 'story-time', corpusId: null, title: 'Story time', schedule: WEEKDAYS },
  { programId: 'printed-activity', corpusId: 'beeloo:coloring', title: 'Coloring page', schedule: WEEKDAYS },
  { programId: 'gratitude', corpusId: null, title: 'Gratitude' },
];

/** done: finished today; held: sheet in hand; fail: status error; waiting: under way. */
function launchers({ done = [], held = false, fail = [], waiting = [] } = {}) {
  const status = (id) => async () => (fail.includes(id)
    ? { error: true }
    : { error: false, enrolled: true, doneToday: done.includes(id), waiting: waiting.includes(id) });
  return new Map([
    ['story-time', { surface: null, locationHint: 'on the living room TV', status: status('story-time') }],
    ['printed-activity', { surface: null, status: status('printed-activity'), hasOpenSheet: async () => held }],
    ['gratitude', { surface: 'portal', status: status('gratitude'), launch: async () => ({ decision: 'dispatched' }) }],
  ]);
}

function sequence(opts = {}, { plan = PLAN, day = '2026-12-09', schedule = null, bypassed = [] } = {}) {
  return new PrereaderCardSequence({
    assignments: { get: async () => ({ programs: plan }) },
    launchers: launchers(opts),
    prereaders: ['learner_p'],
    studyDay: () => day, // 2026-12-09 is a Wednesday
    householdSchedule: () => schedule,
    dayBypasses: { activeFor: async ({ programId }) => (bypassed.includes(programId) ? { bypassId: 'b1' } : null) },
    logger: { error: vi.fn() },
  });
}
const kinds = (steps) => steps.map((s) => `${s.kind}:${s.programId ?? ''}`);

describe('PrereaderCardSequence.steps', () => {
  it('desk work first in plan order, then elsewhere, then done', async () => {
    expect(kinds(await sequence().steps({ learnerId: 'learner_p' })))
      .toEqual(['sheet:printed-activity', 'screen:gratitude', 'elsewhere:story-time', 'done:']);
  });

  it('with the sheet done, gratitude is next even if story time is not done', async () => {
    expect((await sequence({ done: ['printed-activity'] }).steps({ learnerId: 'learner_p' }))[0])
      .toMatchObject({ kind: 'screen', programId: 'gratitude', label: 'Gratitude' });
  });

  it('a sheet in hand and gratitude mid-break are under way, after elsewhere', async () => {
    expect(kinds(await sequence({ held: true, waiting: ['gratitude'] }).steps({ learnerId: 'learner_p' })))
      .toEqual(['elsewhere:story-time', 'waiting:printed-activity', 'waiting:gratitude', 'done:']);
  });

  it('everything done is done; off-schedule, away-day and bypassed work is not owed', async () => {
    expect(kinds(await sequence({ done: ['printed-activity', 'gratitude', 'story-time'] }).steps({ learnerId: 'learner_p' }))).toEqual(['done:']);
    // Saturday: the weekday entries are off schedule; gratitude (daily) is owed.
    expect(kinds(await sequence({}, { day: '2026-12-12' }).steps({ learnerId: 'learner_p' }))).toEqual(['screen:gratitude', 'done:']);
    // An away day asks nothing.
    const away = { except: [{ from: '2026-12-09', to: '2026-12-09', tier: 'away', label: 'Trip' }] };
    expect(kinds(await sequence({}, { schedule: away }).steps({ learnerId: 'learner_p' }))).toEqual(['done:']);
    // A parent bypassed story time today.
    expect(kinds(await sequence({ done: ['printed-activity', 'gratitude'] }, { bypassed: ['story-time'] }).steps({ learnerId: 'learner_p' }))).toEqual(['done:']);
  });

  it('an unreadable status is skipped, and a thrown read answers null', async () => {
    expect((await sequence({ fail: ['printed-activity'] }).steps({ learnerId: 'learner_p' }))[0]).toMatchObject({ kind: 'screen' });
    const broken = new PrereaderCardSequence({
      assignments: { get: async () => { throw new Error('disk'); } }, launchers: launchers(), studyDay: () => '2026-12-09', logger: { error: vi.fn() },
    });
    expect(await broken.steps({ learnerId: 'learner_p' })).toBeNull();
  });

  it('isPrereader reads the configured list', () => {
    const s = sequence();
    expect(s.isPrereader('learner_p')).toBe(true);
    expect(s.isPrereader('learner_r')).toBe(false);
  });
});

const SHEET = { kind: 'sheet', programId: 'printed-activity', corpusId: 'beeloo:coloring', label: 'Coloring page' };
const SCREEN = { kind: 'screen', programId: 'gratitude', corpusId: null, label: 'Gratitude' };
const AWAY = { kind: 'elsewhere', programId: 'story-time', label: 'Story time', locationHint: 'on the living room TV' };
const DONE = { kind: 'done' };

function card({ steps, sheet = { decision: 'dispatched', message: 'Printing your page.' }, screen = { decision: 'dispatched' }, prereader = true }) {
  const agendaPrints = [];
  const launched = [];
  const info = vi.fn();
  const uc = new ResolvePersonalCard({
    buildAgenda: { execute: async () => ({ offers: [], createdSessions: [], document: { id: 'agenda' } }) },
    receipts: { print: async (doc) => { agendaPrints.push(doc.id); return { printed: true }; } },
    cardTapSheets: { picks: async () => [], launch: async (a) => { launched.push(['sheet', a]); if (sheet instanceof Error) throw sheet; return sheet; } },
    prereader: {
      isPrereader: () => prereader,
      steps: async () => steps,
      launchScreen: async (a) => { launched.push(['screen', a]); if (screen instanceof Error) throw screen; return screen; },
    },
    logger: { info, warn: vi.fn(), debug: vi.fn(), error: vi.fn() },
  });
  return { uc, agendaPrints, launched, info };
}

describe('ResolvePersonalCard for a pre-reader', () => {
  it('prints the next sheet and never the agenda', async () => {
    const { uc, agendaPrints, launched, info } = card({ steps: [SHEET, SCREEN, AWAY, DONE] });
    expect(await uc.execute({ learnerId: 'learner_p' })).toMatchObject({ status: 'activity_printed', printed: true });
    expect(launched).toEqual([['sheet', { learnerId: 'learner_p', corpusId: 'beeloo:coloring' }]]);
    expect(agendaPrints).toEqual([]);
    expect(info.mock.calls.find(([e]) => e === 'school.card.prereader-step')[1]).toMatchObject({ learnerId: 'learner_p', step: 'sheet', decision: 'dispatched' });
  });

  it('opens the next program on the screen', async () => {
    const { uc, agendaPrints, launched } = card({ steps: [SCREEN, DONE] });
    expect(await uc.execute({ learnerId: 'learner_p' })).toMatchObject({ status: 'program_opened', programId: 'gratitude', printed: false });
    expect(launched).toEqual([['screen', { learnerId: 'learner_p', programId: 'gratitude', corpusId: null }]]);
    expect(agendaPrints).toEqual([]);
  });

  it('a sheet that will not print is passed over for the next step', async () => {
    const { uc, launched } = card({ steps: [SHEET, SCREEN, DONE], sheet: { decision: 'failed', message: 'PDF unreadable' } });
    expect(await uc.execute({ learnerId: 'learner_p' })).toMatchObject({ status: 'program_opened' });
    expect(launched.map(([k]) => k)).toEqual(['sheet', 'screen']);
  });

  it('a launcher that throws is a failure, not an escape', async () => {
    const { uc } = card({ steps: [SCREEN, AWAY, DONE], screen: new Error('boom') });
    expect(await uc.execute({ learnerId: 'learner_p' })).toMatchObject({ status: 'go_elsewhere', label: 'Story time' });
  });

  it('every desk step failed and nothing elsewhere: the failure, never "All done"', async () => {
    const { uc } = card({ steps: [SCREEN, DONE], screen: { decision: 'denied', message: 'The school screen is busy right now.' } });
    expect(await uc.execute({ learnerId: 'learner_p' })).toMatchObject({ status: 'launch_failed', message: 'The school screen is busy right now.' });
  });

  it('names work somewhere else, work under way, and a finished day, without paper', async () => {
    const away = card({ steps: [AWAY, DONE] });
    expect(await away.uc.execute({ learnerId: 'learner_p' })).toMatchObject({ status: 'go_elsewhere', label: 'Story time', locationHint: 'on the living room TV' });
    const held = card({ steps: [{ kind: 'waiting', programId: 'printed-activity', corpusId: 'c', label: 'Coloring page', reason: 'sheet-in-hand' }, DONE] });
    expect(await held.uc.execute({ learnerId: 'learner_p' })).toMatchObject({ status: 'under_way', message: 'Finish your coloring page, then scan it.' });
    expect(held.launched).toEqual([]);
    const done = card({ steps: [DONE] });
    expect(await done.uc.execute({ learnerId: 'learner_p' })).toMatchObject({ status: 'day_done', printed: false });
    for (const c of [away, held, done]) expect(c.agendaPrints).toEqual([]);
  });

  it('a sheet that just printed says so, not "already have today\'s agenda"', async () => {
    const { uc } = card({ steps: [SHEET, DONE], sheet: { decision: 'failed', code: 'just-printed', message: 'That sheet just printed.' } });
    expect(await uc.execute({ learnerId: 'learner_p' })).toMatchObject({ status: 'under_way', message: 'Your page just printed. Check the printer.' });
  });

  it('falls back to the ordinary card when not a pre-reader or the plan cannot be read', async () => {
    for (const opts of [{ prereader: false, steps: [DONE] }, { steps: null }]) {
      const { uc, agendaPrints } = card(opts);
      expect((await uc.execute({ learnerId: 'learner_p' })).status).toBe('agenda_printed');
      expect(agendaPrints).toEqual(['agenda']);
    }
  });
});

describe('print-agenda handler for a pre-reader tap', () => {
  it('tells the panel what is next when nothing printed or opened', async () => {
    const realtime = { cardNext: vi.fn(), cardPrinted: vi.fn() };
    const handler = makePrintAgendaHandler({
      resolvePersonalCard: { execute: async () => ({ status: 'go_elsewhere', label: 'Story time', locationHint: 'on the living room TV', message: 'm' }) },
      realtime, clock: () => new Date(0), logger: { info() {}, warn() {} },
    });
    await handler({ learnerId: 'learner_p', location: 'schoolroom' });
    expect(realtime.cardNext).toHaveBeenCalledWith(expect.objectContaining({ learnerId: 'learner_p', step: 'go_elsewhere', label: 'Story time', locationHint: 'on the living room TV' }));
    expect(realtime.cardPrinted).not.toHaveBeenCalled();
  });

  it('a program that opened gets no banner; a failed launch is retryable', async () => {
    const realtime = { cardNext: vi.fn() };
    const opened = makePrintAgendaHandler({ resolvePersonalCard: { execute: async () => ({ status: 'program_opened' }) }, realtime, logger: { info() {}, warn() {} } });
    await opened({ learnerId: 'learner_p' });
    expect(realtime.cardNext).not.toHaveBeenCalled();
    const failed = makePrintAgendaHandler({ resolvePersonalCard: { execute: async () => ({ status: 'launch_failed', label: 'Gratitude' }) }, realtime, logger: { info() {}, warn() {} } });
    expect(await failed({ learnerId: 'learner_p' })).toMatchObject({ retryable: true });
    expect(realtime.cardNext).toHaveBeenCalledTimes(1);
  });
});
