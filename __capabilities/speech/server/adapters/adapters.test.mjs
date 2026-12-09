import { describe, it, expect, vi } from 'vitest';
import { mkdtempSync, rmSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { signRequest } from './polly/sigv4.mjs';
import { PollySpeechGateway } from './polly/PollySpeechGateway.mjs';
import { OpenAISpeechGateway } from './openai/OpenAISpeechGateway.mjs';
import { FileSpokenClipRepository } from './FileSpokenClipRepository.mjs';
import { SpokenLine } from '../domain/SpokenLine.mjs';
import { VoiceProfile } from '../domain/VoiceProfile.mjs';

const EXAMPLE = { accessKeyId: 'AKIDEXAMPLE', secretAccessKey: 'wJalrXUtnFEMI/K7MDENG+bPxRfiCYEXAMPLEKEY' };

describe('sigv4', () => {
  it("matches AWS's get-vanilla test vector", () => {
    const headers = signRequest(
      { method: 'GET', url: 'https://example.amazonaws.com/' },
      EXAMPLE,
      { region: 'us-east-1', service: 'service', now: new Date('2015-08-30T12:36:00Z') },
    );
    expect(headers.Authorization).toBe('AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE/20150830/us-east-1/service/aws4_request, '
      + 'SignedHeaders=host;x-amz-date, Signature=5fa00fa31553b73ebf1942676e86291e8372ff2a2260956d9b8aae1d763fbf31');
    expect(headers['x-amz-date']).toBe('20150830T123600Z');
  });

  it('signs a session token when there is one', () => {
    const h = signRequest({ method: 'POST', url: 'https://polly.us-west-2.amazonaws.com/v1/speech', body: '{}' },
      { ...EXAMPLE, sessionToken: 'tok' }, { region: 'us-west-2', service: 'polly', now: new Date('2026-12-09T00:00:00Z') });
    expect(h['x-amz-security-token']).toBe('tok');
    expect(h.Authorization).toContain('SignedHeaders=host;x-amz-date;x-amz-security-token');
  });
});

describe('PollySpeechGateway', () => {
  it('posts a signed SynthesizeSpeech for mp3 in the profile voice', async () => {
    const httpClient = { downloadBuffer: vi.fn(async () => Buffer.from([1, 2, 3])) };
    const g = new PollySpeechGateway({ httpClient, credentials: EXAMPLE, now: () => new Date('2026-12-09T00:00:00Z') });
    const out = await g.synthesize(SpokenLine.from('Hi'), new VoiceProfile({ voice: 'Kevin', style: 'ignored' }));
    const [url, opts] = httpClient.downloadBuffer.mock.calls[0];
    expect(url).toBe('https://polly.us-west-2.amazonaws.com/v1/speech');
    expect(JSON.parse(opts.body)).toEqual({ Engine: 'neural', OutputFormat: 'mp3', Text: 'Hi', TextType: 'text', VoiceId: 'Kevin' });
    expect(opts.headers.Authorization).toMatch(/^AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE\/20261209\/us-west-2\/polly\/aws4_request/);
    expect(out).toEqual({ audio: Buffer.from([1, 2, 3]), contentType: 'audio/mpeg' });
    expect(g.sourceId).toBe('polly:neural:Ivy');
  });

  it('a provider error propagates; missing credentials refuse construction', async () => {
    const httpClient = { downloadBuffer: async () => { throw new Error('403'); } };
    await expect(new PollySpeechGateway({ httpClient, credentials: EXAMPLE }).synthesize(SpokenLine.from('Hi'), new VoiceProfile()))
      .rejects.toThrow('403');
    expect(() => new PollySpeechGateway({ httpClient, credentials: {} })).toThrow(/credentials/);
  });
});

describe('OpenAISpeechGateway', () => {
  it('maps voice and style to the client call', async () => {
    const client = { generateSpeechBuffer: vi.fn(async () => Buffer.from([7])) };
    const g = new OpenAISpeechGateway({ client });
    const out = await g.synthesize(SpokenLine.from('Hello'), new VoiceProfile({ voice: 'shimmer', style: 'Warm and slow.' }));
    expect(client.generateSpeechBuffer).toHaveBeenCalledWith('Hello', {
      model: 'gpt-4o-mini-tts', voice: 'shimmer', instructions: 'Warm and slow.', responseFormat: 'mp3', usageTags: { app: 'speech' },
    });
    expect(out.contentType).toBe('audio/mpeg');
    expect(g.sourceId).toBe('openai:gpt-4o-mini-tts:nova');
    await g.synthesize(SpokenLine.from('Hello'), new VoiceProfile());
    expect(client.generateSpeechBuffer.mock.calls[1][1]).toMatchObject({ voice: 'nova' });
    expect(client.generateSpeechBuffer.mock.calls[1][1]).not.toHaveProperty('instructions');
  });
});

describe('FileSpokenClipRepository', () => {
  it('round-trips a clip and keys by source, voice, style and text', async () => {
    const root = mkdtempSync(join(tmpdir(), 'speech-'));
    try {
      const repo = new FileSpokenClipRepository({ root });
      const line = SpokenLine.from('All done today!');
      const p = new VoiceProfile({ voice: 'a', style: 's' });
      expect(await repo.find('src', line, p)).toBeNull();
      await repo.save('src', line, p, { audio: Buffer.from([5, 6]), contentType: 'audio/mpeg' });
      expect(await repo.find('src', line, p)).toEqual({ audio: Buffer.from([5, 6]), contentType: 'audio/mpeg' });
      expect(await repo.find('other', line, p)).toBeNull();
      expect(await repo.find('src', line, new VoiceProfile({ voice: 'b', style: 's' }))).toBeNull();
      expect(await repo.find('src', line, new VoiceProfile({ voice: 'a' }))).toBeNull();
      const [shard] = readdirSync(root);
      expect(shard).toMatch(/^[0-9a-f]{2}$/);
      await expect(repo.save('src', line, p, { audio: Buffer.from([1]), contentType: 'audio/ogg' })).rejects.toThrow();
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('needs an absolute root', () => {
    expect(() => new FileSpokenClipRepository({ root: 'rel' })).toThrow();
  });
});
