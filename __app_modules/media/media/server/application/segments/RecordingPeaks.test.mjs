import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync, readdirSync } from 'fs';
import os from 'os';
import path from 'path';
import { RecordingPeaks } from './RecordingPeaks.mjs';

const pcm = () => Buffer.alloc(16000); // 1 s at 8 kHz s16le -> 200 bins
const quiet = { info() {}, warn() {} };
const fakePlex = () => ({
  getMetadata: vi.fn(async (rk) => ({ MediaContainer: { Metadata: [{ ratingKey: rk, updatedAt: 111, Media: [{ Part: [{ id: 9, key: `/library/parts/9/${rk}/file.mp3`, Stream: [] }] }] }] } })),
  buildUrl: (p) => `http://plex${p}?X-Plex-Token=t`,
});
const deferred = () => { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };
const settle = () => new Promise((r) => setTimeout(r, 30));

let dir;
beforeEach(() => { dir = mkdtempSync(path.join(os.tmpdir(), 'rp-')); });
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe('RecordingPeaks', () => {
  it('pending first, then serves a window of the cached bins', async () => {
    const runPcm = vi.fn(async () => pcm());
    const rp = new RecordingPeaks({ plex: fakePlex(), cacheDir: dir, runPcm, logger: quiet });
    expect(await rp.window('plex:100', 0.25, 0.5)).toEqual({ state: 'pending' });
    await settle();
    const r = await rp.window('plex:100', 0.25, 0.5);
    expect(r.state).toBe('ready');
    expect(r.body.start).toBe(0.25);
    expect(r.body.end).toBe(0.5);
    expect(r.body.rate).toBe(200);
    expect(Buffer.from(r.body.peaks, 'base64').length).toBe(50);
    expect(readdirSync(dir)).toEqual(['100-9-111.peaks']);
    expect(runPcm.mock.calls[0][0]).toContain('http://plex/library/parts/9/100/file.mp3?X-Plex-Token=t');
    expect(runPcm.mock.calls[0][0]).not.toContain('-ss');
  });

  it('clamps the window to the recording', async () => {
    const rp = new RecordingPeaks({ plex: fakePlex(), cacheDir: dir, runPcm: async () => pcm(), logger: quiet });
    await rp.window('plex:1', 0, 1); await settle();
    const r = await rp.window('plex:1', 0.5, 5000);
    expect(r.body.start).toBe(0.5);
    expect(r.body.end).toBe(1);
  });

  it('a second instance reads the cache file without running', async () => {
    const mk = (runPcm) => new RecordingPeaks({ plex: fakePlex(), cacheDir: dir, runPcm, logger: quiet });
    await mk(async () => pcm()).window('plex:1', 0, 1); await settle();
    const runPcm = vi.fn();
    expect((await mk(runPcm).window('plex:1', 0, 1)).state).toBe('ready');
    expect(runPcm).not.toHaveBeenCalled();
  });

  it('concurrent first calls share one run', async () => {
    const runPcm = vi.fn(async () => pcm());
    const rp = new RecordingPeaks({ plex: fakePlex(), cacheDir: dir, runPcm, logger: quiet });
    await Promise.all([rp.window('plex:2', 0, 1), rp.window('plex:2', 0, 1)]);
    await settle();
    expect(runPcm).toHaveBeenCalledTimes(1);
  });

  it('serializes runs of different recordings', async () => {
    const d1 = deferred();
    const runPcm = vi.fn((args) => (args.some((a) => String(a).includes('/3/')) ? d1.promise : Promise.resolve(pcm())));
    const rp = new RecordingPeaks({ plex: fakePlex(), cacheDir: dir, runPcm, logger: quiet });
    await rp.window('plex:3', 0, 1);
    await rp.window('plex:4', 0, 1);
    await settle();
    expect(runPcm).toHaveBeenCalledTimes(1);
    d1.resolve(pcm());
    await settle();
    expect(runPcm).toHaveBeenCalledTimes(2);
  });

  it('a failed run reports failed and retries only after 10 minutes', async () => {
    let t = 1_000_000;
    const runPcm = vi.fn(async () => { throw new Error('ffmpeg exploded'); });
    const rp = new RecordingPeaks({ plex: fakePlex(), cacheDir: dir, runPcm, now: () => t, logger: quiet });
    await rp.window('plex:5', 0, 1); await settle();
    expect(await rp.window('plex:5', 0, 1)).toEqual({ state: 'failed', reason: 'ffmpeg exploded' });
    t += 9 * 60_000;
    expect((await rp.window('plex:5', 0, 1)).state).toBe('failed');
    expect(runPcm).toHaveBeenCalledTimes(1);
    t += 2 * 60_000;
    expect((await rp.window('plex:5', 0, 1)).state).toBe('pending');
    await settle();
    expect(runPcm).toHaveBeenCalledTimes(2);
  });

  it('non-plex ids, missing parts and missing plex fail', async () => {
    const rp = new RecordingPeaks({ plex: fakePlex(), cacheDir: dir, runPcm: async () => pcm(), logger: quiet });
    expect(await rp.window('files:x', 0, 1)).toEqual({ state: 'failed', reason: 'unsupported source' });
    const plex = { getMetadata: async () => ({ MediaContainer: { Metadata: [{}] } }), buildUrl: (p) => p };
    expect((await new RecordingPeaks({ plex, cacheDir: dir, runPcm: async () => pcm(), logger: quiet }).window('plex:7', 0, 1)).state).toBe('failed');
    expect((await new RecordingPeaks({ cacheDir: dir, logger: quiet }).window('plex:7', 0, 1)).state).toBe('failed');
  });
});
