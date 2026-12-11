import { describe, expect, it } from 'vitest';
import { FileAdapter } from './FileAdapter.mjs';

describe('FileAdapter.qualityOptions', () => {
  it('a video with an audio rendition offers auto and audio', async () => {
    const files = new FileAdapter({ mediaBasePath: '/nowhere' });
    files.audioSource = async () => ({ path: '/nowhere/a.mp4' });
    await expect(files.qualityOptions({ id: 'files:a.mp4', mediaType: 'video', mediaUrl: '/api/v1/proxy/media/stream/a.mp4' }))
      .resolves.toEqual([{ id: 'auto' }, { id: 'audio', format: 'mp3' }]);
  });

  it('anything else offers only auto', async () => {
    const files = new FileAdapter({ mediaBasePath: '/nowhere' });
    await expect(files.qualityOptions({ id: 'files:a.mp3', mediaType: 'audio' })).resolves.toEqual([{ id: 'auto' }]);
  });
});

describe('FileAdapter.mintStream', () => {
  const video = { id: 'files:a.mp4', mediaType: 'video', mediaUrl: '/api/v1/proxy/media/stream/a.mp4' };
  const make = (item, audio = true) => {
    const files = new FileAdapter({ mediaBasePath: '/nowhere' });
    files.getItem = async () => item;
    files.audioSource = async () => (audio ? { path: '/nowhere/a.mp4' } : null);
    return files;
  };

  it('audio only is the mp3 rendition', async () => {
    await expect(make(video).mintStream('a.mp4', { quality: 'audio' })).resolves.toEqual({
      kind: 'found', url: '/api/v1/proxy/media/stream/a.mp4?stream=audio', streamSessionId: null, deliveredQuality: 'audio',
    });
  });

  it('any picture quality is the file itself', async () => {
    await expect(make(video).mintStream('a.mp4', { quality: '240' })).resolves.toMatchObject({ url: video.mediaUrl, deliveredQuality: 'source' });
  });

  it('a silent video has no audio only; a missing file is not found', async () => {
    await expect(make(video, false).mintStream('a.mp4', { quality: 'audio' })).resolves.toEqual({ kind: 'not_found', reason: 'no-audio-track' });
    await expect(make(null).mintStream('gone.mp4', {})).resolves.toEqual({ kind: 'not_found', reason: 'not-a-file' });
  });
});
