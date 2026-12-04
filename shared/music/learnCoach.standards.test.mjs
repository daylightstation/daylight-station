import { describe, expect, it, vi } from 'vitest';
import { OLD_SILVER_POLICY } from './__fixtures__/oldSilverPolicy.mjs';
import { applyCoachEvent, createCoachPlan, learnerStandards, projectCoach, wantsListenFirst } from './learnCoach.mjs';
import { currentStep } from './learnSkipping.mjs';

// `sheetmusic.learners.<id>.standards.rhythmStep: false`: no rhythm step for this learner. Coins are judged as for anyone.
const DAY = '2026-12-04';
const segments = [{ id: 'a', inMeasure: 0, outMeasure: 3, playableParts: ['rh', 'lh'] }];
const planOf = (standards) => createCoachPlan({ scoreId: 'files:s.mxl', fingerprint: 's', segments, tempoMap: [{ onsetQuarter: 0, bpm: 90 }],
  certification: OLD_SILVER_POLICY, standards });
const off = { rhythmStep: false };
const take = (criteria) => ({ status: 'completed', inputContractVersion: 'onsets-v1', criteria: { completeness: 1, cleanliness: 1, placement: 1, ...criteria },
  diagnostics: { expected_notes: 16, matched_notes: 16, wrong_notes: 0, missed_notes: 0 } });
const good = take({}); const late = take({ placement: 0.2 });
let n = 0;
const play = (state, plan, task, result) => applyCoachEvent(state, { id: `s${n += 1}`, type: 'outcome', task, result }, { plan, now: `${DAY}T12:00:00Z`, dayKey: DAY });
const twice = (state, plan, task, result) => play(play(state, plan, task, result), plan, task, result);
const view = (plan, state) => projectCoach({ plan, state, dayKey: DAY });
const step = (plan, find) => plan.tasks.find(find);
const timedHand = (plan) => step(plan, (t) => /^timed-\d+-rh$/.test(t.skill));
const bronze = (plan) => twice(undefined, plan, step(plan, (t) => t.assist === 'none'), good);

describe('learnerStandards', () => {
  const learners = { Learner1: { standards: { rhythmStep: false } }, learner2: { testOutFirst: false } };
  it('reads the learner\'s block by trimmed, case-folded id; none for anyone else', () => {
    expect(learnerStandards(learners, ' LEARNER1 ')).toEqual({ rhythmStep: false });
    expect(learnerStandards(learners, 'learner2')).toBeNull();
    expect(learnerStandards(learners, 'nobody')).toBeNull();
    expect(learnerStandards(null, 'learner1')).toBeNull();
    expect(learnerStandards(learners, null)).toBeNull();
  });
  it('ignores anything that is not a boolean, with a warning', () => {
    for (const standards of [{ rhythmStep: 'false' }, { rhythmStep: 0 }, 'off', [false]]) {
      const warn = vi.fn();
      expect(learnerStandards({ a: { standards } }, 'a', warn)).toBeNull();
      expect(warn).toHaveBeenCalledTimes(1);
    }
    const warn = vi.fn();
    expect(learnerStandards({ a: { standards: { rhythmStep: true } } }, 'a', warn)).toEqual({ rhythmStep: true });
    expect(learnerStandards({ a: {} }, 'a', warn)).toBeNull();
    expect(warn).not.toHaveBeenCalled();
  });
});

describe('a plan with the rhythm step off', () => {
  it('without a block behaves as before: the rhythm step comes first on the Gold lap', () => {
    const plan = planOf();
    expect(plan.standards).toEqual({ rhythmStep: true });
    expect(planOf({ rhythmStep: 'no' }).standards).toEqual({ rhythmStep: true });
    const projection = view(plan, bronze(plan));
    expect(projection.gold.a.skill).toBe('rhythm');
    expect(projection.rhythmSkipped.a).toBe(false);
    expect(projection.segments[0].skills.some((skill) => skill.skipped)).toBe(false);
  });

  it('has the same tasks and keys, and reports the rhythm skipped with no event written', () => {
    const plan = planOf(off);
    expect(plan.tasks.map((t) => t.key)).toEqual(planOf().tasks.map((t) => t.key));
    const state = { ...bronze(plan), warmups: { a: DAY } };
    const projection = view(plan, state);
    expect(projection.rhythmSkipped.a).toBe(true);
    expect(state.skippedRhythm).toBeUndefined();
    expect(projection.gold.a.skill).toBe(timedHand(plan).skill);
    expect(projection.recommended.skill).toBe(timedHand(plan).skill);
    // The skipped step is never the ladder's current one, so a strict ladder does not lock the step after it.
    expect(currentStep(projection.segments[0]).skill).toBe(timedHand(plan).skill);
  });

  it('ignores a saved rhythm resume, the step or a drill of it', () => {
    const standard = planOf(); const plan = planOf(off);
    const rhythm = step(standard, (t) => t.rhythm);
    const saved = twice(bronze(standard), standard, rhythm, take({ completeness: 0.4 }));
    expect(saved.goldResume.rhythm).toBe(true);
    expect(view(standard, saved).goldResume).not.toBeNull();
    expect(view(plan, saved).goldResume).toBeNull();
    expect(view(plan, { ...saved, goldResume: rhythm }).goldResume).toBeNull();
  });

  it('never offers Tap the rhythm: that dead end is listened to, then exits', () => {
    const standard = planOf(); const plan = planOf(off);
    const slow = timedHand(plan);
    expect(twice(undefined, standard, timedHand(standard), late).goldResume.reason).toBe('rhythm');
    let state = twice(undefined, plan, slow, late);
    expect(state.goldResume.key).toBe(slow.key);
    expect(state.listened.a).toMatchObject({ key: slow.key });
    expect(wantsListenFirst(state.evidence, slow, view(plan, state).segments[0], state, DAY)).toBe(true);
    state = twice(state, plan, slow, late);
    expect(state.setAside.a).toBe(DAY);
    expect(state.exits.a.win.reason).toBe('win');
    expect(state.skippedRhythm).toBeUndefined();
  });

  it('keeps achievements and certificates as they were, with the block added or removed', () => {
    const standard = planOf(); const plan = planOf(off);
    const earned = twice(bronze(standard), standard, step(standard, (t) => t.mastery), good);
    const a = view(standard, earned); const b = view(plan, earned);
    expect(b.certifications).toEqual(a.certifications);
    expect(b.certifications.a.gold).not.toBeNull();
    expect(b.piece).toEqual(a.piece);
    expect(b.state.achievements).toBe(earned.achievements);
  });
});
