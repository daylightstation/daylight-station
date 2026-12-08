import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync, cpSync, readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import yaml from 'js-yaml';
import { YamlProgramStore } from '../adapters/YamlProgramStore.mjs';
import { AgendaWriteLanes } from '../adapters/AgendaWriteLanes.mjs';
import { validateProgram, validateSeriesV2 } from '../domain/programContract.mjs';
import { ProgramMigration } from './ProgramMigration.mjs';

const fixtures = path.join(path.dirname(fileURLToPath(import.meta.url)), '__fixtures__', 'program-migration');
const ids = { householdId: 'home', seriesId: 'together' };
const now = new Date('2026-12-08T20:00:00Z');

let dir;
let migration;
const seriesDir = () => path.join(dir, 'agendas', 'series', 'together');
const planFile = (planId) => path.join(seriesDir(), 'plans', `${planId}.yml`);
const editPlan = (planId, edit) => {
  const document = yaml.load(readFileSync(planFile(planId), 'utf8'));
  edit(document);
  writeFileSync(planFile(planId), yaml.dump(document));
};
const run = (meetingDay = 'sunday') => migration.plan({ ...ids, meetingDay, now });

function treeHash(root) {
  const hash = createHash('sha256');
  const walk = (folder) => {
    for (const name of readdirSync(folder).sort()) {
      const full = path.join(folder, name);
      hash.update(full);
      if (statSync(full).isDirectory()) {
        walk(full);
      } else {
        hash.update(readFileSync(full));
      }
    }
  };
  walk(root);
  return hash.digest('hex');
}

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'agenda-'));
  cpSync(fixtures, seriesDir(), { recursive: true });
  const store = new YamlProgramStore({ pathForHousehold: () => dir, lanes: new AgendaWriteLanes() });
  migration = new ProgramMigration({ store, clock: () => now });
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe('ProgramMigration.plan', () => {
  it('summarises the move in plain language and finds nothing blocking', async () => {
    const result = await run();
    expect(result.report.blockers).toEqual([]);
    expect(result.report.summary).toBe('6 rows on, 1 unchecked; 3 past meetings kept; 1 upcoming meeting converted');
    expect(result.report.verify.compared).toEqual(['2026-11-22', '2026-11-29', '2026-12-06', '2026-12-13']);
    expect(result.report.verify.differences).toEqual([]);
  });

  it('writes nothing', async () => {
    const before = treeHash(dir);
    await run();
    await run('wednesday');
    expect(treeHash(dir)).toBe(before);
  });

  it('builds valid series and program documents with the series calendar', async () => {
    const { series, program } = await run();
    expect(validateSeriesV2(series)).toEqual({ valid: true, errors: [] });
    expect(validateProgram(program)).toEqual({ valid: true, errors: [] });
    expect(series.calendar).toEqual({
      frequency: 'weekly',
      timezone: 'America/Los_Angeles',
      meeting_day: 'sunday',
      rollover: '03:00',
    });
    expect(series.revision).toBe(2);
    expect(program.metadata).toEqual({ resume: false, fixed_order: true });
    expect(program.sections).toEqual([{ uid: 'section-0', rows: [
      'row-open', 'row-turn', 'row-review', 'row-video', 'row-game', 'row-close', 'row-dedicate',
    ] }]);
  });

  it('infers rules from the data only', async () => {
    const { program } = await run();
    const kinds = Object.fromEntries(Object.entries(program.rows).map(([rowId, row]) => [rowId, row.rule]));
    expect(kinds).toEqual({
      'row-open': { kind: 'pick', when_empty: 'hold' },
      'row-turn': { kind: 'pick', when_empty: 'hold' },
      'row-review': { kind: 'repeat' },
      'row-video': { kind: 'repeat' },
      'row-game': { kind: 'repeat' },
      'row-close': { kind: 'pick', when_empty: 'hold' },
      'row-dedicate': { kind: 'repeat' },
    });
    expect(program.rows['row-open'].item).toEqual({ continuous: false });
    expect(program.rows['row-review'].item).toEqual({
      image: '/media/img/lists/review.png',
      input: 'app:review',
      action: 'Open',
    });
  });

  it('starts every row at the first meeting and leaves an always-unchecked row off in its place', async () => {
    const { program } = await run();
    expect(program.rows['row-review'].span).toEqual({ from: '2026-11-22', until: null });
    expect(program.rows['row-video'].off_from).toBe('2026-11-22');
    expect(program.rows['row-review'].off_from).toBeUndefined();
  });

  it('names a row by its label when another row shares its title', async () => {
    const { program } = await run();
    expect(program.rows['row-dedicate'].title).toBe('Dedicate');
    expect(program.rows['row-dedicate'].label).toBeUndefined();
    expect(program.rows['row-turn'].title).toBe('Turn');
  });

  it('keeps past meetings as history and converts the upcoming one into planned cells', async () => {
    const { program, history, occurrences, moves } = await run();
    expect(Object.keys(history.held)).toEqual(['2026-11-22', '2026-11-29', '2026-12-06']);
    expect(history.held['2026-11-29']).toEqual({
      plan_id: 'plan-b',
      rows: {
        'row-open': 'plan-b-open',
        'row-turn': 'plan-b-turn',
        'row-review': 'plan-b-review',
        'row-video': 'plan-b-video',
        'row-game': 'plan-b-game',
        'row-close': 'plan-b-close',
        'row-dedicate': 'plan-b-dedicate',
      },
    });
    expect(history.aliases).toEqual({ 'plan-d': '2026-12-13' });
    expect(occurrences).toEqual(['2026-12-13']);
    expect(moves).toEqual([{ from: 'plans/plan-d.yml', to: '_backups/pre-program-2026-12-08/plans/plan-d.yml' }]);
    expect(program.rows['row-open'].cells).toEqual({ '2026-12-13': { input: 'src:song/201' } });
    expect(program.rows['row-turn'].cells).toEqual({ '2026-12-13': { input: 'app:chooser/person-1' } });
    expect(program.rows['row-close'].cells).toEqual({ '2026-12-13': { input: 'src:song/50' } });
    expect(program.rows['row-review'].cells).toBeUndefined();
  });

  it('keeps people ids and moves the activity setup onto its row', async () => {
    const { program } = await run();
    expect(program.people).toEqual([
      { id: 'roster-0', person: { kind: 'user', id: 'person-1' } },
      { id: 'roster-1', person: { kind: 'user', id: 'person-4' } },
    ]);
    expect(program.rows['row-game'].setup.settings.modes.by_player).toEqual({ 'roster-1': 'reader' });
  });

  it('works for a series that meets on another weekday', async () => {
    const result = await run('wednesday');
    expect(result.report.blockers).toEqual([]);
    expect(Object.keys(result.history.held)).toEqual(['2026-11-18', '2026-11-25', '2026-12-02']);
    expect(result.history.aliases).toEqual({ 'plan-d': '2026-12-09' });
  });

  it('a row whose title does not match its position blocks the move', async () => {
    editPlan('plan-b', (plan) => {
      plan.list.sections[0].items[2].title = 'Something else';
    });
    const { report } = await run();
    expect(report.blockers).toHaveLength(1);
    expect(report.blockers[0]).toMatch(/Sun Nov 29/);
  });

  it('an upcoming roster or setup that differs from the defaults blocks the move', async () => {
    editPlan('plan-d', (plan) => {
      plan.participants.pop();
    });
    expect((await run()).report.blockers.join(' ')).toMatch(/people/);
    cpSync(fixtures, seriesDir(), { recursive: true });
    editPlan('plan-d', (plan) => {
      plan.activity_settings['plan-d-game'].settings.autostart = false;
    });
    expect((await run()).report.blockers.join(' ')).toMatch(/settings/);
  });

  it('leaves out a plan that was never published, and says so', async () => {
    editPlan('plan-b', (plan) => {
      plan.state = 'draft';
    });
    const { history, report } = await run();
    expect(Object.keys(history.held)).toEqual(['2026-11-22', '2026-12-06']);
    expect(report.blockers).toEqual(['Sun Nov 29: the plan was never published (draft), so it is left out.']);
  });

  it('a past meeting that history could not read back blocks the move', async () => {
    editPlan('plan-c', (plan) => {
      delete plan.list.sections[0].items[1].uid;
    });
    const { report } = await run();
    expect(report.blockers.join(' ')).toMatch(/Sun Dec 6: ".*" would not be kept as played/);
  });

  it('refuses a series that is already on the program model, or missing', async () => {
    writeFileSync(path.join(seriesDir(), 'series.yml'), yaml.dump({ schema: 'agenda-series/v2' }));
    await expect(run()).rejects.toMatchObject({ code: 'invalid_document' });
    await expect(migration.plan({ householdId: 'home', seriesId: 'none', meetingDay: 'sunday', now }))
      .rejects.toMatchObject({ code: 'not_found' });
    const badDay = migration.plan({ ...ids, meetingDay: 'someday', now });
    await expect(badDay).rejects.toMatchObject({ code: 'invalid_request' });
  });
});
