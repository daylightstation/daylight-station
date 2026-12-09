import { describe, expect, it, vi } from 'vitest';
import express from 'express';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import request from '../../../../tests/_lib/memory-http/request.mjs';
import { createSpeechModule } from '../composition.mjs';

const silent = { info() {}, warn() {}, error() {}, debug() {} };
const client = (impl) => ({ isConfigured: () => true, generateSpeechBuffer: vi.fn(impl ?? (async () => Buffer.from([1, 2, 3]))) });

function app(module) {
  const a = express();
  a.use('/speech', module.router);
  return a;
}

describe('speech module + router', () => {
  it('answers audio, then serves the kept clip', async () => {
    const root = mkdtempSync(join(tmpdir(), 'speech-api-'));
    try {
      const c = client();
      const m = createSpeechModule({ config: { provider: 'openai', voice: 'nova', style: 'Warm.' }, openaiSpeechClient: c, clipRoot: root, spendPath: join(root, 'spend'), logger: silent });
      expect(m.enabled).toBe(true);
      const first = await request(app(m)).get('/speech/clip?text=All%20done%20today!');
      expect(first.status).toBe(200);
      expect(first.headers['content-type']).toMatch(/audio\/mpeg/);
      expect(first.headers['cache-control']).toBe('public, max-age=31536000, immutable');
      expect(first.headers['x-speech-cache']).toBe('miss');
      const again = await request(app(m)).get('/speech/clip?text=All%20done%20today!');
      expect(again.headers['x-speech-cache']).toBe('hit');
      expect(c.generateSpeechBuffer).toHaveBeenCalledTimes(1);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('400 for a line that cannot be spoken; 503 when the provider fails', async () => {
    const root = mkdtempSync(join(tmpdir(), 'speech-api-'));
    try {
      const ok = createSpeechModule({ config: { provider: 'openai' }, openaiSpeechClient: client(), clipRoot: root, spendPath: join(root, 'spend'), logger: silent });
      expect((await request(app(ok)).get('/speech/clip?text=')).status).toBe(400);
      expect((await request(app(ok)).get(`/speech/clip?text=${'a'.repeat(301)}`)).status).toBe(400);
      const down = createSpeechModule({ config: { provider: 'openai' }, openaiSpeechClient: client(async () => { throw new Error('down'); }), clipRoot: root, spendPath: join(root, 'spend'), logger: silent });
      const res = await request(app(down)).get('/speech/clip?text=Hi');
      expect(res.status).toBe(503);
      expect(res.headers['cache-control']).toBe('no-store');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('is off (503) when absent, disabled, unconfigured, or Polly has no credentials', async () => {
    const warn = vi.fn();
    const log = { ...silent, warn };
    for (const m of [
      createSpeechModule({ config: null, logger: log }),
      createSpeechModule({ config: { enabled: false }, logger: log }),
      createSpeechModule({ config: { provider: 'openai' }, openaiSpeechClient: { isConfigured: () => false }, clipRoot: '/tmp/x', spendPath: '/tmp/x/spend', logger: log }),
      createSpeechModule({ config: { provider: 'polly' }, httpClient: { downloadBuffer() {} }, secret: () => null, clipRoot: '/tmp/x', spendPath: '/tmp/x/spend', logger: log }),
      createSpeechModule({ config: { provider: 'nope' }, clipRoot: '/tmp/x', spendPath: '/tmp/x/spend', logger: log }),
    ]) {
      expect(m.enabled).toBe(false);
      expect((await request(app(m)).get('/speech/clip?text=Hi')).status).toBe(503);
    }
    expect(warn.mock.calls.map(([, d]) => d.reason)).toEqual(['openai-not-configured', 'polly-not-configured', 'unknown-provider:nope']);
  });

  it('builds Polly when its credentials exist', () => {
    const secrets = { AWS_POLLY_ACCESS_KEY_ID: 'AKID', AWS_POLLY_SECRET_ACCESS_KEY: 'sk' };
    const m = createSpeechModule({
      config: { provider: 'polly', voice: 'Ivy', polly: { region: 'us-east-1' } },
      httpClient: { downloadBuffer: async () => Buffer.from([1]) }, secret: (k) => secrets[k] ?? null, clipRoot: '/tmp/x', spendPath: '/tmp/x/spend', logger: silent,
    });
    expect(m).toMatchObject({ enabled: true, provider: 'polly' });
  });

  it('applies the configured budget per account and refuses without a spend ledger', () => {
    const info = vi.fn();
    const m = createSpeechModule({
      config: { provider: 'openai', budgets: { openai: { daily_usd: 0.2, monthly_usd: 2 } } },
      openaiSpeechClient: client(), clipRoot: '/tmp/x', spendPath: '/tmp/x/spend', logger: { ...silent, info },
    });
    expect(info.mock.calls.find(([e]) => e === 'speech.enabled')[1]).toMatchObject({ dailyUsd: 0.2, monthlyUsd: 2 });
    const warn = vi.fn();
    expect(createSpeechModule({ config: { provider: 'openai' }, openaiSpeechClient: client(), clipRoot: '/tmp/x', logger: { ...silent, warn } }).enabled).toBe(false);
    expect(warn.mock.calls[0][1]).toEqual({ reason: 'no-spend-ledger' });
    expect(m.enabled).toBe(true);
  });
});
