import { describe, it, expect, vi } from 'vitest';
import { GetSpokenClip } from './GetSpokenClip.mjs';
import { VoiceProfile } from '../../domain/VoiceProfile.mjs';
import { InvalidSpokenLineError, SpeechUnavailableError } from '../../domain/errors.mjs';

const AUDIO = new Uint8Array([9, 9, 9]);

function harness({ kept = null, synth, save, find, now, maxNewClipsPerHour, failureBackoffMs } = {}) {
  const store = new Map(kept ? [[kept.text, kept.clip]] : []);
  const gateway = {
    sourceId: 'src-a',
    synthesize: vi.fn(synth ?? (async () => ({ audio: AUDIO, contentType: 'audio/mpeg' }))),
  };
  const repository = {
    find: vi.fn(find ?? (async (_s, line) => store.get(line.text) ?? null)),
    save: vi.fn(save ?? (async (_s, line, _p, clip) => { store.set(line.text, clip); })),
  };
  const logger = { info: vi.fn(), warn: vi.fn(), debug: vi.fn() };
  const uc = new GetSpokenClip({
    gateway, repository, profile: new VoiceProfile({ voice: 'v', style: 's' }), logger,
    ...(now ? { now } : {}), ...(maxNewClipsPerHour ? { maxNewClipsPerHour } : {}), ...(failureBackoffMs ? { failureBackoffMs } : {}),
  });
  return { uc, gateway, repository, logger };
}
const events = (fn, name) => fn.mock.calls.filter(([e]) => e === name).map(([, d]) => d);

describe('GetSpokenClip', () => {
  it('a kept clip is answered without synthesis', async () => {
    const { uc, gateway, logger } = harness({ kept: { text: 'Hi there.', clip: { audio: AUDIO, contentType: 'audio/mpeg' } } });
    const clip = await uc.execute({ text: ' Hi   there. ' });
    expect(clip.fromCache).toBe(true);
    expect(gateway.synthesize).not.toHaveBeenCalled();
    expect(events(logger.info, 'speech.clip.served')[0]).toMatchObject({ fromCache: true, chars: 9 });
  });

  it('a new line is made, kept, and answered; the repeat comes from the store', async () => {
    const { uc, gateway, repository } = harness();
    const first = await uc.execute({ text: 'All done today!' });
    expect(first.fromCache).toBe(false);
    expect(repository.save).toHaveBeenCalledWith('src-a', expect.objectContaining({ text: 'All done today!' }), expect.anything(), { audio: AUDIO, contentType: 'audio/mpeg' });
    expect((await uc.execute({ text: 'All done today!' })).fromCache).toBe(true);
    expect(gateway.synthesize).toHaveBeenCalledTimes(1);
  });

  it('two requests at once share one synthesis', async () => {
    let release;
    const gate = new Promise((r) => { release = r; });
    const { uc, gateway } = harness({ synth: async () => { await gate; return { audio: AUDIO, contentType: 'audio/mpeg' }; } });
    const both = Promise.all([uc.execute({ text: 'Next: Story time' }), uc.execute({ text: 'Next:  Story time' })]);
    await new Promise((r) => setTimeout(r, 0));
    release();
    const [a, b] = await both;
    expect(gateway.synthesize).toHaveBeenCalledTimes(1);
    expect(a).toBe(b);
  });

  it('a store that cannot be written still answers the clip', async () => {
    const { uc, logger } = harness({ save: async () => { throw new Error('EACCES'); } });
    expect((await uc.execute({ text: 'Hello' })).byteLength).toBe(3);
    expect(events(logger.warn, 'speech.clip.save-failed')).toHaveLength(1);
  });

  it('an unreadable store is treated as a miss', async () => {
    const { uc, gateway, logger } = harness({ find: async () => { throw new Error('EIO'); } });
    await uc.execute({ text: 'Hello' });
    expect(gateway.synthesize).toHaveBeenCalledTimes(1);
    expect(events(logger.warn, 'speech.clip.store-unreadable')).toHaveLength(1);
  });

  it('a provider failure is SpeechUnavailableError, logged, and nothing is kept', async () => {
    const { uc, repository, logger } = harness({ synth: async () => { throw new Error('503'); } });
    await expect(uc.execute({ text: 'Hello' })).rejects.toBeInstanceOf(SpeechUnavailableError);
    expect(repository.save).not.toHaveBeenCalled();
    expect(events(logger.warn, 'speech.clip.failed')[0]).toMatchObject({ error: '503' });
  });

  it('a bad line is refused before any work', async () => {
    const { uc, repository } = harness();
    await expect(uc.execute({ text: '' })).rejects.toBeInstanceOf(InvalidSpokenLineError);
    expect(repository.find).not.toHaveBeenCalled();
  });

  it('makes at most N new lines an hour; kept lines are still served', async () => {
    let t = 0;
    const { uc, gateway, logger } = harness({ now: () => t, maxNewClipsPerHour: 2 });
    await uc.execute({ text: 'one' });
    await uc.execute({ text: 'two' });
    await expect(uc.execute({ text: 'three' })).rejects.toBeInstanceOf(SpeechUnavailableError);
    expect(events(logger.warn, 'speech.clip.over-budget')).toHaveLength(1);
    expect((await uc.execute({ text: 'one' })).fromCache).toBe(true);
    t = 3_600_001;
    await uc.execute({ text: 'three' });
    expect(gateway.synthesize).toHaveBeenCalledTimes(3);
  });

  it('after a provider failure, backs off before trying a new line again', async () => {
    let t = 0;
    let fail = true;
    const { uc, gateway } = harness({ now: () => t, failureBackoffMs: 30_000, synth: async () => { if (fail) throw new Error('down'); return { audio: AUDIO, contentType: 'audio/mpeg' }; } });
    await expect(uc.execute({ text: 'a' })).rejects.toBeInstanceOf(SpeechUnavailableError);
    fail = false;
    t = 10_000;
    await expect(uc.execute({ text: 'b' })).rejects.toBeInstanceOf(SpeechUnavailableError);
    expect(gateway.synthesize).toHaveBeenCalledTimes(1);
    t = 30_001;
    expect((await uc.execute({ text: 'b' })).fromCache).toBe(false);
  });
});
