// tests/unit/suite/adapters/RetroArchSyncAdapter.test.mjs
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { RetroArchSyncAdapter } from "../../../../__capabilities/content-catalog/server/adapters/providers/retroarch/RetroArchSyncAdapter.mjs";

const MOCK_PLAYLIST = {
  items: [
    {
      path: '/storage/emulated/0/Games/N64/Mario Kart 64 (USA).n64',
      label: 'Mario Kart 64 (USA)',
      core_path: '/data/local/tmp/mupen64plus_next_gles3_libretro_android.so',
      crc32: 'DEADBEEF'
    },
    {
      path: '/storage/emulated/0/Games/N64/Star Fox 64 (USA).n64',
      label: 'Star Fox 64 (USA)',
      core_path: '/data/local/tmp/mupen64plus_next_gles3_libretro_android.so',
      crc32: '12345678'
    }
  ]
};

const PLAYLISTS = '/storage/emulated/0/RetroArch/playlists';
const SAVES = '/storage/emulated/0/RetroArch/saves';
const THUMBS = '/storage/emulated/0/RetroArch/thumbnails';

/** A PNG header carrying width and height, enough for the IHDR read. */
function pngHeader(width, height) {
  const buf = Buffer.alloc(24);
  buf.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  buf.writeUInt32BE(width, 16);
  buf.writeUInt32BE(height, 20);
  return buf;
}

const notFound = (path) => Object.assign(new Error(`not found: ${path}`), { code: 'not_found' });

describe('RetroArchSyncAdapter', () => {
  let adapter;
  let fileSource;
  let mockWriteCatalog;
  let mockReadCatalog;
  let logger;

  beforeEach(() => {
    fileSource = {
      list: vi.fn(async (path) => {
        if (path === PLAYLISTS) {
          return [
            { name: 'Nintendo 64.lpl', isDirectory: false, size: 10, modifiedMs: 1 },
            { name: 'notes.txt', isDirectory: false, size: 1, modifiedMs: 1 },
            { name: 'backup.lpl', isDirectory: true, size: 0, modifiedMs: 1 },
          ];
        }
        if (path === SAVES) {
          return [
            { name: 'Mario Kart 64 (USA).srm', isDirectory: false, size: 512, modifiedMs: Date.UTC(2026, 0, 2) },
            { name: 'Mario Kart 64 (USA).state1', isDirectory: false, size: 512, modifiedMs: Date.UTC(2026, 0, 5) },
          ];
        }
        throw notFound(path);
      }),
      read: vi.fn(async (path) => {
        if (path === `${PLAYLISTS}/Nintendo 64.lpl`) {
          return { contentType: 'application/json', bytes: Buffer.from(JSON.stringify(MOCK_PLAYLIST)) };
        }
        if (path === `${THUMBS}/Nintendo 64/Named_Boxarts/Mario Kart 64 (USA).png`) {
          return { contentType: 'image/png', bytes: pngHeader(200, 150) };
        }
        throw notFound(path);
      }),
    };

    mockReadCatalog = vi.fn().mockReturnValue({
      sync: {},
      games: {},
      overrides: { 'n64/mario-kart-64': { title: 'MK64 Custom' } }
    });

    mockWriteCatalog = vi.fn();
    logger = { info: vi.fn(), debug: vi.fn(), warn: vi.fn(), error: vi.fn() };

    adapter = new RetroArchSyncAdapter({
      fileSource,
      sourceConfig: { playlists_path: PLAYLISTS, saves_path: SAVES, thumbnails_path: THUMBS },
      consoleConfig: {
        n64: { label: 'Nintendo 64', core: '/data/local/tmp/mupen64plus_next_gles3_libretro_android.so' }
      },
      readCatalog: mockReadCatalog,
      writeCatalog: mockWriteCatalog,
      logger
    });
  });

  it('requires a file source', () => {
    expect(() => new RetroArchSyncAdapter({ readCatalog: vi.fn(), writeCatalog: vi.fn() })).toThrow(/fileSource/);
  });

  describe('sync', () => {
    it('lists playlists, parses games, preserves overrides, and writes catalog', async () => {
      const result = await adapter.sync();

      expect(fileSource.list).toHaveBeenCalledWith(PLAYLISTS);
      expect(fileSource.read).toHaveBeenCalledWith(`${PLAYLISTS}/Nintendo 64.lpl`);
      expect(fileSource.read).not.toHaveBeenCalledWith(`${PLAYLISTS}/backup.lpl`);
      expect(mockWriteCatalog).toHaveBeenCalledTimes(1);

      const writtenCatalog = mockWriteCatalog.mock.calls[0][0];
      expect(writtenCatalog.games.n64).toHaveLength(2);
      expect(writtenCatalog.games.n64[0].id).toBe('mario-kart-64-usa');
      expect(writtenCatalog.overrides).toEqual({ 'n64/mario-kart-64': { title: 'MK64 Custom' } });
      expect(writtenCatalog.sync.game_count).toBe(2);
      expect(result.synced).toBe(2);
    });

    it('keeps the encoded thumbnail id and measures the box art by its plain path', async () => {
      await adapter.sync();
      const [mario, starFox] = mockWriteCatalog.mock.calls[0][0].games.n64;

      expect(mario.thumbnail).toBe('Nintendo%2064/Named_Boxarts/Mario%20Kart%2064%20(USA).png');
      expect(mario.thumbRatio).toBe(0.75);
      expect(starFox.thumbRatio).toBeUndefined();
    });

    it('takes last played from the newest save of each ROM', async () => {
      await adapter.sync();
      const [mario, starFox] = mockWriteCatalog.mock.calls[0][0].games.n64;

      expect(mario.lastPlayed).toBe(new Date(Date.UTC(2026, 0, 5)).toISOString());
      expect(starFox.lastPlayed).toBeUndefined();
    });

    it('still writes the catalog when the saves directory cannot be listed', async () => {
      const list = fileSource.list.getMockImplementation();
      fileSource.list.mockImplementation(async (path) => {
        if (path === SAVES) throw Object.assign(new Error('device gone'), { code: 'unavailable' });
        return list(path);
      });

      await adapter.sync();

      expect(mockWriteCatalog).toHaveBeenCalledTimes(1);
      expect(logger.warn).toHaveBeenCalledWith('retroarch.sync.savesSkipped', { error: 'device gone', code: 'unavailable' });
    });

    it('fails the sync when the playlists cannot be listed', async () => {
      fileSource.list.mockRejectedValue(Object.assign(new Error('device gone'), { code: 'unavailable' }));
      await expect(adapter.sync()).rejects.toThrow('device gone');
      expect(mockWriteCatalog).not.toHaveBeenCalled();
    });
  });

  describe('getStatus', () => {
    it('returns sync status from catalog', async () => {
      mockReadCatalog.mockReturnValue({
        sync: { last_synced: '2026-02-23T10:00:00Z', game_count: 30 },
        games: {}, overrides: {}
      });

      const status = await adapter.getStatus();
      expect(status).toEqual({ lastSynced: '2026-02-23T10:00:00Z', itemCount: 30 });
    });

    it('returns null/zero when no catalog exists', async () => {
      mockReadCatalog.mockReturnValue(null);
      const status = await adapter.getStatus();
      expect(status).toEqual({ lastSynced: null, itemCount: 0 });
    });
  });
});
