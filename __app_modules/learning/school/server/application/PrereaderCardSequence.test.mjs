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

/** done: program ids finished today; held: sheet in hand; fail: status error. */
function launchers({ done = [], held = false, fail = [] } = {}) {
  const status = (id) => async () => (fail.includes(id)
    ? { error: true }
    : { error: false, enrolled: true, doneToday: done.includes(id) });
  return new Map([
    ['story-time', { surface: null, locationHint: 'on the living room TV', status: status('story-time') }],
    ['printed-activity', { surface: null, status: status('printed-activity'), hasOpenSheet: async () => held }],
    ['gratitude', { surface: 'portal', status: status('gratitude'), launch: async () => ({ decision: 'dispatched' }) }],
  ]);
}

function sequence(opts = {}, plan = PLAN) {
  return new PrereaderCardSequence({
    assignments: { get: async () => ({ programs: plan }) },
    launchers: launchers(opts),
    prereaders: ['learner_p'],
    studyDay: () => '2026-12-09', // a Wednesday
    logger: { error: vi.fn() },
  });
}

describe('PrereaderCardSequence.next', () => {
  it('desk work first, in plan order: the sheet prints before gratitude opens', async () => {
    expect(await sequence().next({ learnerId: 'learner_p' })).toMatchObject({ kind: 'sheet', corpusId: 'beeloo:coloring', inHand: false });
  });

  it('with the sheet done, gratitude opens on the screen even if story time is not done', async () => {
    expect(await sequence({ done: ['printed-activity'] }).next({ learnerId: 'learner_p' }))
      .toMatchObject({ kind: 'screen', programId: 'gratitude', label: 'Gratitude' });
  });

  it('a sheet already in hand is passed over for the next desk work', async () => {
    expect(await sequence({ held: true }).next({ learnerId: 'learner_p' })).toMatchObject({ kind: 'screen', programId: 'gratitude' });
  });

  it('only story time left: names where it is, launches nothing', async () => {
    expect(await sequence({ done: ['printed-activity', 'gratitude'] }).next({ learnerId: 'learner_p' }))
      .toEqual({ kind: 'elsewhere', programId: 'story-time', label: 'Story time', locationHint: 'on the living room TV' });
  });

  it('a held sheet is offered again only once nothing else is left', async () => {
    expect(await sequence({ held: true, done: ['story-time', 'gratitude'] }).next({ learnerId: 'learner_p' }))
      .toMatchObject({ kind: 'sheet', inHand: true });
  });

  it('everything done is done; work off today\'s schedule is not owed', async () => {
    expect(await sequence({ done: ['printed-activity', 'gratitude', 'story-time'] }).next({ learnerId: 'learner_p' })).toEqual({ kind: 'done' });
    const weekend = new PrereaderCardSequence({
      assignments: { get: async () => ({ programs: PLAN }) }, launchers: launchers({ done: ['gratitude'] }),
      studyDay: () => '2026-12-12', // a Saturday
    });
    expect(await weekend.next({ learnerId: 'learner_p' })).toEqual({ kind: 'done' });
  });

  it('an unreadable status is skipped, and a thrown read answers null', async () => {
    expect(await sequence({ fail: ['printed-activity'] }).next({ learnerId: 'learner_p' })).toMatchObject({ kind: 'screen' });
    const broken = new PrereaderCardSequence({
      assignments: { get: async () => { throw new Error('disk'); } }, launchers: launchers(), studyDay: () => '2026-12-09', logger: { error: vi.fn() },
    });
    expect(await broken.next({ learnerId: 'learner_p' })).toBeNull();
  });

  it('isPrereader reads the configured list', () => {
    const s = sequence();
    expect(s.isPrereader('learner_p')).toBe(true);
    expect(s.isPrereader('learner_r')).toBe(false);
  });
});

function card({ step, sheet = { decision: 'dispatched', message: 'Printing your page.' }, screen = { decision: 'dispatched' }, prereader = true }) {
  const agendaPrints = [];
  const launched = [];
  const info = vi.fn();
  const uc = new ResolvePersonalCard({
    buildAgenda: { execute: async () => ({ offers: [], createdSessions: [], document: { id: 'agenda' } }) },
    receipts: { print: async (doc) => { agendaPrints.push(doc.id); return { printed: true }; } },
    cardTapSheets: { picks: async () => [], launch: async (a) => { launched.push(['sheet', a]); return sheet; } },
    prereader: {
      isPrereader: () => prereader,
      next: async () => step,
      launchScreen: async (a) => { launched.push(['screen', a]); return screen; },
    },
    logger: { info, warn: vi.fn(), debug: vi.fn(), error: vi.fn() },
  });
  return { uc, agendaPrints, launched, info };
}

describe('ResolvePersonalCard for a pre-reader', () => {
  it('prints the next sheet and never the agenda', async () => {
    const { uc, agendaPrints, launched, info } = card({ step: { kind: 'sheet', programId: 'printed-activity', corpusId: 'beeloo:coloring', label: 'Coloring page' } });
    expect(await uc.execute({ learnerId: 'learner_p' })).toMatchObject({ status: 'activity_printed', printed: true });
    expect(launched).toEqual([['sheet', { learnerId: 'learner_p', corpusId: 'beeloo:coloring' }]]);
    expect(agendaPrints).toEqual([]);
    expect(info.mock.calls.find(([e]) => e === 'school.card.prereader-step')[1]).toMatchObject({ learnerId: 'learner_p', step: 'sheet', decision: 'dispatched' });
  });

  it('opens the next program on the screen', async () => {
    const { uc, agendaPrints, launched } = card({ step: { kind: 'screen', programId: 'gratitude', corpusId: null, label: 'Gratitude' } });
    expect(await uc.execute({ learnerId: 'learner_p' })).toMatchObject({ status: 'program_opened', programId: 'gratitude', printed: false });
    expect(launched).toEqual([['screen', { learnerId: 'learner_p', programId: 'gratitude', corpusId: null }]]);
    expect(agendaPrints).toEqual([]);
  });

  it('a screen that will not open is retryable and says so', async () => {
    const { uc } = card({ step: { kind: 'screen', programId: 'gratitude', label: 'Gratitude' }, screen: { decision: 'denied', message: 'The school screen is busy right now.' } });
    expect(await uc.execute({ learnerId: 'learner_p' })).toMatchObject({ status: 'launch_failed', retryable: true, message: 'The school screen is busy right now.' });
  });

  it('names work somewhere else, and a finished day, without paper', async () => {
    const away = card({ step: { kind: 'elsewhere', programId: 'story-time', label: 'Story time', locationHint: 'on the living room TV' } });
    expect(await away.uc.execute({ learnerId: 'learner_p' })).toMatchObject({ status: 'go_elsewhere', label: 'Story time', locationHint: 'on the living room TV' });
    expect(away.agendaPrints).toEqual([]);
    const done = card({ step: { kind: 'done' } });
    expect(await done.uc.execute({ learnerId: 'learner_p' })).toMatchObject({ status: 'day_done', printed: false });
    expect(done.agendaPrints).toEqual([]);
  });

  it('a sheet that just printed is acknowledged, not reprinted', async () => {
    const { uc } = card({ step: { kind: 'sheet', corpusId: 'c', label: 'Coloring page', inHand: true }, sheet: { decision: 'failed', code: 'just-printed', message: 'That sheet just printed.' } });
    expect(await uc.execute({ learnerId: 'learner_p' })).toMatchObject({ status: 'agenda_suppressed', printed: false });
  });

  it('falls back to the ordinary card when not a pre-reader or the sequence cannot decide', async () => {
    for (const opts of [{ prereader: false, step: { kind: 'done' } }, { step: null }]) {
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
