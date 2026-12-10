/**
 * NOT A TRY, NOT WRITTEN (owner ruling 2026-12-09: "typos are acceptable,
 * ragequitting is not"). Filler — mashed keys, loose jamo, a confident
 * "filler" from the judge — writes no row and stays due. A wrong or
 * misspelled answer is still a try and is recorded as before. A missing or
 * failing judge refuses nothing.
 */
import { describe, it, expect, vi } from 'vitest';
import { LanguageStudyService } from "./LanguageStudyService.mjs";

const CORPUS = {
  id: 'test-korean',
  label: 'Test Korean',
  languages: { source: 'EN', target: 'KR' },
  audio_base: 'apps/school/language/test-korean',
  sentences: [
    { seq: 1, text: { EN: "The weather's nice today.", KR: '오늘 날씨가 좋아요.' } },
  ],
};
const EQUIPPED = { microphone: true, textInput: ['EN', 'KR'] };
const AT = Date.parse('2026-07-21T10:00:00Z');

class FakeDatastore {
  constructor() { this.events = []; this.progress = null; }
  listCorpusIds() { return [CORPUS.id]; }
  readCorpus(id) { return id === CORPUS.id ? CORPUS : null; }
  readProgress() { return this.progress; }
  writeProgress(_u, _c, p) { this.progress = p; return p; }
  appendEvent(_u, _c, e) { this.events.push(e); return e; }
  readAllEvents() { return this.events; }
  listRecordingKeys() { return new Set(); }
  resolveAudioPath(c, seq, lang) { return `/media/${c}/${seq}-${lang}.mp3`; }
}

function makeDue(ds, rung) {
  const chain = ['repetition', 'dictation', 'recording', 'interpretation'];
  const index = chain.indexOf(rung);
  for (let i = 0; i < index; i += 1) {
    ds.appendEvent('kckern', CORPUS.id, {
      at: new Date(AT - (index - i) * 86_400_000).toISOString(),
      day: i + 1, seq: 1, rung: chain[i], attributedTo: 'kckern',
    });
  }
  ds.writeProgress('kckern', CORPUS.id, { corpus: CORPUS.id, day: index + 1, daily_limit: 5, last_activity: null });
}

const judgement = (effort, effortConfidence, extra = {}) => ({
  score: 0, level: 0, confidence: 0.9, judge: 'model', model: 'jev-test', ms: 50, effort, effortConfidence, ...extra,
});

function setup({ judge = vi.fn(async () => judgement('attempt', 0.9)), rung = 'interpretation', clock = { t: AT } } = {}) {
  const ds = new FakeDatastore();
  makeDue(ds, rung);
  const logger = { warn: vi.fn(), info: vi.fn(), debug: vi.fn(), error: vi.fn() };
  const svc = new LanguageStudyService({
    datastore: ds, now: () => clock.t, timezone: 'UTC', logger, meaningJudge: judge ? { judge } : null,
  });
  const written = () => ds.events.filter((e) => e.rung === rung);
  return { ds, svc, logger, judge, written, clock };
}
const ARGS = { userId: 'kckern', corpusId: CORPUS.id, seq: 1, capabilities: EQUIPPED, method: 'typed' };

describe('submitAttempt — filler is refused and not written', () => {
  it('refuses a confident "filler" from the judge, writes nothing, and logs lengths only', async () => {
    const { svc, written, logger } = setup({ judge: vi.fn(async () => judgement('filler', 0.95)) });
    const result = await svc.submitAttempt({ ...ARGS, rung: 'interpretation', given: 'hfdskja', runId: 'r1' });
    expect(result).toEqual({ refused: true, reason: 'filler' });
    expect(written()).toHaveLength(0);
    const call = logger.info.mock.calls.find(([e]) => e === 'school.language.refused');
    expect(call[1]).toMatchObject({ rung: 'interpretation', stage: 'submit', reason: 'filler', chars: 7, effortConfidence: 0.95 });
    expect(JSON.stringify(call)).not.toContain('hfdskja');
  });

  it('refuses loose jamo on dictation without asking the judge', async () => {
    const judge = vi.fn(async () => judgement('attempt', 0.9));
    const { svc, written } = setup({ judge, rung: 'dictation' });
    const result = await svc.submitAttempt({ ...ARGS, rung: 'dictation', given: 'ㅁㄴㅇㄹ' });
    expect(result).toEqual({ refused: true, reason: 'loose-jamo' });
    expect(judge).not.toHaveBeenCalled();
    expect(written()).toHaveLength(0);
  });

  it('records a wrong but real try (judge says attempt) — typos are acceptable', async () => {
    const { svc, written } = setup({ rung: 'dictation', judge: vi.fn(async () => judgement('attempt', 0.9, { match: 'misspelled' })) });
    const event = await svc.submitAttempt({ ...ARGS, rung: 'dictation', given: '오늘 날시가 조아요' });
    expect(event.refused).toBeUndefined();
    expect(written()).toHaveLength(1);
    expect(event.heard).toMatchObject({ effort: 'attempt', effortConfidence: 0.9 });
  });

  it('records a "filler" the judge is unsure of', async () => {
    const { svc, written } = setup({ judge: vi.fn(async () => judgement('filler', 0.5)) });
    const event = await svc.submitAttempt({ ...ARGS, rung: 'interpretation', given: 'wether' });
    expect(event.refused).toBeUndefined();
    expect(written()).toHaveLength(1);
  });

  it('a failing or absent judge refuses nothing that passes the code rules', async () => {
    const failing = setup({ judge: vi.fn(async () => { throw new Error('down'); }) });
    expect((await failing.svc.submitAttempt({ ...ARGS, rung: 'interpretation', given: 'hfdskja' })).refused).toBeUndefined();
    expect(failing.written()).toHaveLength(1);
    const none = setup({ judge: null });
    expect((await none.svc.submitAttempt({ ...ARGS, rung: 'interpretation', given: 'hfdskja' })).refused).toBeUndefined();
    expect(none.written()).toHaveLength(1);
  });

  it('a reveal is never refused', async () => {
    const { svc, written, judge } = setup({ judge: vi.fn(async () => judgement('filler', 1)) });
    const event = await svc.submitAttempt({ ...ARGS, method: null, rung: 'interpretation', revealed: true });
    expect(event.refused).toBeUndefined();
    expect(judge).not.toHaveBeenCalled();
    expect(written()).toHaveLength(1);
  });

  it('refuses a word or two of the sentence by coverage, without asking the judge', async () => {
    const judge = vi.fn(async () => judgement('attempt', 0.9));
    const { svc, written } = setup({ judge, rung: 'dictation' });
    expect(await svc.submitAttempt({ ...ARGS, rung: 'dictation', given: '오늘' })).toEqual({ refused: true, reason: 'too-short' });
    expect(judge).not.toHaveBeenCalled();
    expect(written()).toHaveLength(0);
  });

  it('the sentence stays due after a refusal', async () => {
    const { svc } = setup({ judge: vi.fn(async () => judgement('filler', 0.95)) });
    await svc.submitAttempt({ ...ARGS, rung: 'interpretation', given: 'sdfg' });
    const day = svc.getDay({ userId: 'kckern', corpusId: CORPUS.id, capabilities: EQUIPPED });
    expect(day.queue.find((e) => e.seq === 1 && e.rung === 'interpretation')?.done).toBe(false);
  });
});

describe('screenAttempt — the check before the model answer is shown', () => {
  it('refuses filler and writes nothing', async () => {
    const { svc, written, logger } = setup({ judge: vi.fn(async () => judgement('filler', 0.9)) });
    expect(await svc.screenAttempt({ ...ARGS, rung: 'interpretation', given: 'hfdskjasdf' })).toEqual({ refused: true, reason: 'filler' });
    expect(written()).toHaveLength(0);
    expect(logger.info.mock.calls.find(([e]) => e === 'school.language.refused')[1].stage).toBe('screen');
  });

  it('passes a try, and the submit that follows reuses the judgement (one model call)', async () => {
    const { svc, judge, written } = setup();
    expect(await svc.screenAttempt({ ...ARGS, rung: 'interpretation', given: 'the weather is nice' })).toEqual({ refused: false });
    const event = await svc.submitAttempt({ ...ARGS, rung: 'interpretation', given: 'the weather is nice ' });
    expect(judge).toHaveBeenCalledTimes(1);
    expect(written()).toHaveLength(1);
    expect(event.meaning).toMatchObject({ effort: 'attempt' });
  });

  it('asks again once the kept judgement is stale', async () => {
    const clock = { t: AT };
    const { svc, judge } = setup({ clock });
    await svc.screenAttempt({ ...ARGS, rung: 'interpretation', given: 'the weather is nice' });
    clock.t = AT + 11 * 60 * 1000;
    await svc.submitAttempt({ ...ARGS, rung: 'interpretation', given: 'the weather is nice' });
    expect(judge).toHaveBeenCalledTimes(2);
  });
});
