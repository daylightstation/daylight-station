/**
 * PrereaderCardSequence — what a pre-reader's card tap at the school desk
 * does next (2026-12-09).
 *
 * A child who cannot read gets nothing from an agenda: it is paper listing
 * work he cannot pick from. So for a learner named in `school.yml
 * prereaders:`, each tap is spoon-fed the NEXT unfinished thing in his plan,
 * and he does not choose the order:
 *
 *   1. desk work that is not done and not already in hand, in plan order:
 *      a printed sheet prints (`sheet`), an on-screen program opens on the
 *      Portal (`screen`);
 *   2. otherwise work that happens somewhere else (story time at the
 *      living-room reader, a piano lesson) is named, with where (`elsewhere`)
 *      — no paper, nothing launched;
 *   3. otherwise a sheet he already holds but has not scanned back is offered
 *      again (`sheet`, the launcher's lost-sheet reprint and its cooldown);
 *   4. otherwise the day is done (`done`).
 *
 * Work done somewhere else (a story read at its own reader) is simply skipped
 * once its status says done, so the order of THOSE is the child's.
 *
 * READ ONLY. This only decides; `ResolvePersonalCard` acts on the answer.
 * It never throws: a failure answers `null`, and the tap falls back to the
 * ordinary card behaviour rather than doing nothing.
 *
 * @module applications/school/PrereaderCardSequence
 */
import { scheduleVerdict } from '../domain/schoolCalendar.mjs';
import { PRINTED_ACTIVITY_PROGRAM_ID } from '../domain/printedActivity.mjs';

const errText = (err) => (err && err.message) ? err.message : String(err);

export class PrereaderCardSequence {
  #assignments; #launchers; #prereaders; #studyDay; #logger;

  /**
   * @param {object} deps
   * @param {{get: (learnerId: string) => Promise<object|null>}} deps.assignments
   * @param {Map<string, object>|(() => Map<string, object>)} deps.launchers
   *   the program-launcher registry (program id -> launcher)
   * @param {string[]|(() => string[])} deps.prereaders `school.yml prereaders:`
   * @param {() => string} deps.studyDay today's study day (YYYY-MM-DD)
   * @param {object} [deps.logger]
   */
  constructor({ assignments, launchers, prereaders = [], studyDay, logger = console } = {}) {
    if (!assignments || typeof assignments.get !== 'function') throw new Error('PrereaderCardSequence requires assignments');
    if (!launchers) throw new Error('PrereaderCardSequence requires launchers');
    if (typeof studyDay !== 'function') throw new Error('PrereaderCardSequence requires studyDay');
    this.#assignments = assignments;
    this.#launchers = typeof launchers === 'function' ? launchers : () => launchers;
    this.#prereaders = typeof prereaders === 'function' ? prereaders : () => prereaders;
    this.#studyDay = studyDay;
    this.#logger = logger;
  }

  /** Whether this learner's card runs the sequence instead of printing an agenda. */
  isPrereader(learnerId) {
    try {
      const list = this.#prereaders();
      return Array.isArray(list) && list.includes(learnerId);
    } catch {
      return false;
    }
  }

  /**
   * @returns {Promise<null
   *   | {kind: 'sheet', programId: string, corpusId: string, label: string, inHand: boolean}
   *   | {kind: 'screen', programId: string, corpusId: string|null, label: string}
   *   | {kind: 'elsewhere', programId: string, label: string, locationHint: string|null}
   *   | {kind: 'done'}>}
   */
  async next({ learnerId } = {}) {
    try {
      const assignment = await this.#assignments.get(learnerId);
      const programs = Array.isArray(assignment?.programs) ? assignment.programs : [];
      const day = this.#studyDay();
      const launchers = this.#launchers();
      const desk = [];
      const elsewhere = [];
      const inHand = [];
      for (const entry of programs) {
        const programId = entry?.programId;
        const launcher = programId ? launchers.get(programId) : null;
        if (!launcher || typeof launcher.status !== 'function') continue;
        if (!scheduleVerdict(day, entry.schedule ?? null).schoolDay) continue;
        const corpusId = entry.corpusId ?? null;
        const status = await launcher.status({ userId: learnerId, programInstance: corpusId, day });
        // An unreadable status is not "owed": skipping it beats sending a
        // child to work that may already be done.
        if (!status || status.error || status.enrolled === false || status.doneToday) continue;
        const label = entry.title ?? launcher.label ?? programId;
        if (programId === PRINTED_ACTIVITY_PROGRAM_ID && corpusId) {
          const held = typeof launcher.hasOpenSheet === 'function'
            && await launcher.hasOpenSheet({ userId: learnerId, corpusId });
          (held ? inHand : desk).push({ kind: 'sheet', programId, corpusId, label, inHand: Boolean(held) });
        } else if (launcher.surface === 'portal' && typeof launcher.launch === 'function') {
          desk.push({ kind: 'screen', programId, corpusId, label });
        } else {
          elsewhere.push({ kind: 'elsewhere', programId, label, locationHint: launcher.locationHint ?? null });
        }
      }
      return desk[0] ?? elsewhere[0] ?? inHand[0] ?? { kind: 'done' };
    } catch (err) {
      try { this.#logger.error?.('school.card.prereader-next-failed', { learnerId, error: errText(err) }); } catch { /* ignore */ }
      return null;
    }
  }
}

export default PrereaderCardSequence;
