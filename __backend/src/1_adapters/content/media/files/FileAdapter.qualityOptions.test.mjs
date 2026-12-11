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
