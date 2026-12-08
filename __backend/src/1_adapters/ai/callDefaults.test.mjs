import { describe, it, expect, vi } from 'vitest';
import { withCallDefaults, isReasoningModel } from './callDefaults.mjs';

function gateway() {
  return {
    chat: vi.fn(async (_messages, options) => options),
    chatWithImage: vi.fn(async (_messages, _image, options) => options),
    chatStructured: vi.fn(async (_messages, options) => options),
    transcribe: vi.fn(async (_audio, options) => options),
    model: 'adapter-default',
  };
}

describe('withCallDefaults', () => {
  it('fills the configured model and turns reasoning off for reasoning models', async () => {
    const g = withCallDefaults(gateway(), { model: 'gpt-5.6-terra' });
    expect(await g.chat([], { maxTokens: 60, temperature: 0.6 })).toEqual({ maxTokens: 60, temperature: 0.6, model: 'gpt-5.6-terra', reasoningEffort: 'none' });
    expect(await g.chatWithImage([], 'img')).toEqual({ model: 'gpt-5.6-terra', reasoningEffort: 'none' });
    expect(await g.chatStructured([], {})).toEqual({ model: 'gpt-5.6-terra', reasoningEffort: 'none' });
  });

  it('never overrides a model or effort the caller chose', async () => {
    const g = withCallDefaults(gateway(), { model: 'gpt-5.6-terra' });
    expect(await g.chat([], { model: 'gpt-4.1' })).toEqual({ model: 'gpt-4.1' });
    expect(await g.chat([], { reasoningEffort: 'low' })).toEqual({ model: 'gpt-5.6-terra', reasoningEffort: 'low' });
  });

  it('adds no reasoning effort for non-reasoning models', async () => {
    const g = withCallDefaults(gateway(), { model: 'gpt-4.1-mini' });
    expect(await g.chat([], {})).toEqual({ model: 'gpt-4.1-mini' });
  });

  it('leaves other methods, properties and an unconfigured gateway alone', async () => {
    const inner = gateway();
    const g = withCallDefaults(inner, { model: 'gpt-5.6-terra' });
    expect(await g.transcribe('a', { x: 1 })).toEqual({ x: 1 });
    expect(g.model).toBe('adapter-default');
    expect(withCallDefaults(inner, {})).toBe(inner);
    expect(withCallDefaults(inner, { model: '' })).toBe(inner);
  });

  it('recognizes reasoning model families', () => {
    expect(['gpt-5.6-terra', 'gpt-5-mini', 'o3-mini', 'o4-mini'].every(isReasoningModel)).toBe(true);
    expect(['gpt-4.1', 'gpt-4o', null].some(isReasoningModel)).toBe(false);
  });

  it('keeps the defaults on views narrowed with scoped()', async () => {
    const inner = gateway();
    inner.scoped = vi.fn(() => ({ chat: vi.fn(async (_m, options) => options) }));
    const narrowed = withCallDefaults(inner, { model: 'gpt-5.6-luna' }).scoped({ feature: 'text-entry' });
    expect(inner.scoped).toHaveBeenCalledWith({ feature: 'text-entry' });
    expect(await narrowed.chat([], { maxTokens: 100 })).toEqual({ maxTokens: 100, model: 'gpt-5.6-luna', reasoningEffort: 'none' });
  });
});
