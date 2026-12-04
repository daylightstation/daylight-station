// The exit on the kiosk (2026-12-04): after the coach gives up on a step the child gets one easy win, then moves on.
// The office screen has no touch: every move here is a key (`onResultContinue`) or a menu choice (`useKeyStrip`).
import { useState } from 'react';
import { act, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import KeyboardOnlyContext from './office/KeyboardOnlyContext.js';
import LearnCoach from './LearnCoach.jsx';
import { createCoachPlan, projectCoach } from '../../../../../../../shared/music/learnCoach.mjs';
import { OLD_SILVER_POLICY } from '../../../../../../../shared/music/__fixtures__/oldSilverPolicy.mjs';

const h = vi.hoisted(() => ({ lab: null, log: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn(), sampled: vi.fn() } }));
vi.mock('../../../../../../../frontend/src/lib/logging/Logger.js', () => ({ default: () => ({ child: () => h.log }) }));
vi.mock('../../PianoUserContext.jsx', () => ({ usePianoUser: () => ({ currentUser: 'guest' }) }));
vi.mock('../../PianoMidiContext.jsx', () => ({ usePianoMidi: () => ({ connected: true }) }));
vi.mock('../../PianoConfig.jsx', () => ({ usePianoKioskConfigOptional: () => ({ config: { timezone: 'America/Los_Angeles' } }) }));
vi.mock('./LearnLab.jsx', () => ({ default: (props) => { h.lab = props; return <div>Drill surface{props.resultActions}{props.extraControls}</div>; } }));

const plan = createCoachPlan({ scoreId: 'score', fingerprint: 'fp', certification: { testOutFirst: false, ...OLD_SILVER_POLICY }, tempoMap: [{ onsetQuarter: 0, bpm: 90 }], segments: [
  { id: 'a', barLabel: 'Bars 1–4', inMeasure: 0, outMeasure: 3, playableParts: ['rh', 'lh'] },
  { id: 'b', barLabel: 'Bars 5–8', inMeasure: 4, outMeasure: 7, playableParts: ['rh', 'lh'] }] });
const miss = (n) => ({ assessmentId: `miss-${n}`, status: 'completed', score: 0.2, verdict: { passed: false },
  diagnostics: { expected_notes: 16, matched_notes: 4, missed_notes: 12, wrong_notes: 8 }, criteria: { completeness: 0.3, cleanliness: 0.3, placement: 0.2 } });
const win = (passed) => ({ assessmentId: `win-${passed}`, status: 'completed', score: passed ? 1 : 0.1, verdict: { passed },
  diagnostics: { expected_notes: 16, matched_notes: passed ? 16 : 1 }, criteria: { completeness: passed ? 1 : 0.1, cleanliness: 1, placement: 1 } });
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const take = (result) => act(async () => { h.lab.onStarted(); h.lab.onOutcome(result); });
const key = () => act(async () => { h.lab.onResultContinue(); });
const logged = (name) => h.log.info.mock.calls.filter(([event]) => event === name).map(([, data]) => data);

/** Miss whatever is offered, going on by key, until the coach offers the win. */
async function missUntilWin() {
  for (let n = 0; n < 30; n += 1) {
    if (h.lab.coachingTask.reason === 'win') return n;
    await take(miss(n));
    if (h.lab.onResultContinue) await key();
  }
  throw new Error('no exit');
}

function office({ onBack = vi.fn(), onPassageChange = vi.fn(), strip = {} } = {}) {
  const keys = { input: 'keyboard-only', canListen: false, menuOpen: false, publishStrip: (source, entry) => { if (entry) strip[source] = entry; } };
  function Host() {
    const [id, setId] = useState('a');
    return <LearnCoach score={{ id: 'score', musicXml: '<score />' }} plan={plan} segment={plan.segments.find((s) => s.id === id)} onBack={onBack}
      onPassageChange={(next) => { onPassageChange(next); setId(next); }} />;
  }
  render(<KeyboardOnlyContext.Provider value={keys}><Host /></KeyboardOnlyContext.Provider>);
  return { onBack, onPassageChange, strip };
}
const choices = (strip) => Object.fromEntries(JSON.parse(strip.coach.signature)[1].filter(([, , enabled]) => enabled).map(([id, label]) => [id, label]));

describe('the exit on the office screen, keys only', () => {
  beforeEach(() => { h.lab = null; h.log.info.mockClear(); localStorage.clear(); });

  it.each([true, false])('bounce, exit, win take (run passed: %s), then the next unit', async (passed) => {
    const { onPassageChange, strip } = office();
    await missUntilWin();
    expect(h.lab.coachingTask).toMatchObject({ passageId: 'a', reason: 'win', mode: 'free' });
    expect(h.lab.drill.stepId).toBe(h.lab.coachingTask.key);
    expect(logged('piano.learn.coach.exit')).toEqual([expect.objectContaining({ kind: 'set-aside', reason: expect.any(String), passageId: 'a' })]);
    expect(Object.keys(choices(strip))).not.toContain('later');
    await take(win(passed));
    expect(h.lab.card.copy).toMatchObject({ headline: 'You did it', line: 'More next time.' });
    expect(h.lab.resultLabel).toBe('You did it. More next time.');
    expect(logged('piano.learn.coach.win')).toHaveLength(1);
    expect(Object.keys(choices(strip))).not.toContain('retry');
    // Nothing of unit a is started again on the way out.
    expect(h.lab.coachingTask.reason).toBe('win');
    await act(async () => { h.lab.onCardDone(); });
    expect(onPassageChange).toHaveBeenCalledExactlyOnceWith('b');
    expect(h.lab.coachingTask).toMatchObject({ passageId: 'b' });
  });

  it('the exiting miss offers only the win: any key takes it, and no retry is on the menu', async () => {
    const { strip } = office();
    let n = 0;
    while (!logged('piano.learn.coach.exit').length && n < 30) {
      if (h.lab.onResultContinue) await key();
      await take(miss(n += 1));
    }
    expect(h.lab.resultLabel).toBeTruthy();
    expect(h.lab.resultContinueLabel).toBe('have one more, just for fun');
    expect(Object.keys(choices(strip))).not.toContain('retry');
    await key();
    expect(h.lab.coachingTask).toMatchObject({ passageId: 'a', reason: 'win' });
  });

  it('with every unit exited, the win leads back to the piece list', async () => {
    const { onBack } = office();
    await missUntilWin();
    await take(win(true));
    await act(async () => { h.lab.onCardDone(); });
    await missUntilWin();
    expect(h.lab.coachingTask).toMatchObject({ passageId: 'b' });
    await take(win(true));
    expect(onBack).not.toHaveBeenCalled();
    await act(async () => { h.lab.onCardDone(); });
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it('a Gold step that ends in the exit hands over the win, not the Gold wall again', async () => {
    const projected = projectCoach({ plan }).segments[0];
    const timed = projected.skills.find((skill) => skill.track === 'gold' && skill.mode === 'cued' && !skill.rhythm);
    render(<LearnCoach score={{ id: 'score', musicXml: '<score />' }} plan={plan} segment={plan.segments[0]} onBack={vi.fn()} skipping={{ default: 'open' }} />);
    await act(async () => { h.lab.onPickStep({ id: timed.key }); });
    await missUntilWin();
    expect(h.lab.coachingTask).toMatchObject({ passageId: 'a', reason: 'win' });
    expect(logged('piano.learn.coach.exit')).toHaveLength(1);
  });
});

describe('Skip rhythm in a rhythm lineage', () => {
  beforeEach(() => { h.lab = null; localStorage.clear(); });
  it('is offered on a drill of the rhythm step, and skips the step it came from', async () => {
    render(<LearnCoach score={{ id: 'score', musicXml: '<score />' }} plan={plan} segment={plan.segments[0]} onBack={vi.fn()} skipping={{ default: 'open' }} />);
    const rhythm = projectCoach({ plan }).segments[0].skills.find((skill) => skill.rhythm);
    await act(async () => { h.lab.onPickStep({ id: rhythm.key }); });
    await take(miss(1));
    await key();
    await take(miss(2));
    await key();
    expect(h.lab.coachingTask.depth).toBeGreaterThan(0);
    await take(miss(3));
    await act(async () => { screen.getByRole('button', { name: 'Skip rhythm' }).click(); });
    expect(h.lab.coachingTask.rhythm).not.toBe(true);
    expect(h.lab.coachingTask.parent).toBeFalsy();
  });
});

describe('listen first at a dead end', () => {
  beforeEach(() => { h.lab = null; localStorage.clear(); });
  it('plays the bars again on a step already listened to this sitting, a drill included', async () => {
    const step = plan.tasks.find((t) => t.passageId === 'a' && t.skill === 'right');
    const dayKey = today();
    const base = projectCoach({ plan, dayKey });
    const coach = { profileId: 'learner', loaded: true, projection: base, state: base.state, dayKey, saveStatus: 'saved', selectTask: vi.fn(), record: vi.fn() };
    const props = { score: { id: 'score', musicXml: '<score />' }, plan, segment: plan.segments[0], onBack: vi.fn() };
    const { rerender } = render(<LearnCoach {...props} coach={coach} />);
    expect(h.lab.coachingTask.key).toBe(step.key);
    expect(h.lab.autoListen).toBe(false);
    await take(miss(1));
    rerender(<LearnCoach {...props} coach={{ ...coach, state: { ...base.state, listened: { a: { dayKey, key: step.key, misses: 0 } } } }} />);
    expect(h.lab.autoListen).toBe(true);
    act(() => h.lab.onListen({ auto: true }));
    rerender(<LearnCoach {...props} coach={{ ...coach, state: { ...base.state, listened: { a: { dayKey, key: step.key, misses: 0 } } } }} />);
    expect(h.lab.autoListen).toBe(false);
  });
});

