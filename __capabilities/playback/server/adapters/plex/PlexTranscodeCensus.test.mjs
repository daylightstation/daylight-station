// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { PlexTranscodeCensus } from './PlexTranscodeCensus.mjs';

const census = (data) => {
  const httpClient = { get: vi.fn(async () => ({ status: 200, ok: true, data })) };
  return { httpClient, census: new PlexTranscodeCensus({ host: 'http://plex.test:32400/', token: 'test-secret' }, { httpClient, timeoutMs: 800 }) };
};

describe('PlexTranscodeCensus', () => {
  it('counts the picture encodes Plex is running, not copies or finished sessions', async () => {
    const { census: c, httpClient } = census({ MediaContainer: { size: 4, TranscodeSession: [
      { key: 'a', videoDecision: 'transcode', audioDecision: 'transcode', complete: false, throttled: false, speed: 0.7 },
      { key: 'b', videoDecision: 'transcode', audioDecision: 'copy', complete: false, throttled: true },
      { key: 'c', videoDecision: 'copy', audioDecision: 'transcode', complete: false },
      { key: 'd', videoDecision: 'transcode', complete: true },
    ] } });
    expect(await c.countActiveVideoEncodes()).toBe(2);
    expect(httpClient.get).toHaveBeenCalledWith('http://plex.test:32400/transcode/sessions', {
      headers: { Accept: 'application/json', 'X-Plex-Token': 'test-secret' },
      timeout: 800,
    });
  });

  it('an idle server has none', async () => {
    expect(await census({ MediaContainer: { size: 0 } }).census.countActiveVideoEncodes()).toBe(0);
  });

  it('an unreadable answer is an error, never a zero', async () => {
    await expect(census('<html>').census.countActiveVideoEncodes()).rejects.toThrow('no MediaContainer');
  });
});
