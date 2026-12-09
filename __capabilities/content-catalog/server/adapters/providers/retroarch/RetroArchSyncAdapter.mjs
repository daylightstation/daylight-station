/**
 * Syncs the RetroArch game catalog from the files RetroArch keeps on the
 * device: its playlists (games), its saves (last played) and its thumbnails
 * (box-art aspect ratio). Implements ISyncSource.
 *
 * The files are read through an IDeviceFileSource (`fileSource`); which program
 * on the device serves them is chosen by the device config, not here.
 */
import { ISyncSource } from "../../../application/ports/ISyncSource.mjs";

const DEFAULT_SAVES_PATH = '/storage/emulated/0/RetroArch/saves';
/** Thumbnail reads in flight at once; the device serves them one phone's worth at a time. */
const MEASURE_CONCURRENCY = 8;

export class RetroArchSyncAdapter extends ISyncSource {
  #fileSource;
  #sourceConfig;
  #consoleConfig;
  #readCatalog;
  #writeCatalog;
  #logger;

  constructor(options) {
    super();
    if (typeof options?.fileSource?.list !== 'function' || typeof options?.fileSource?.read !== 'function') {
      throw new Error('RetroArchSyncAdapter requires fileSource');
    }
    this.#fileSource = options.fileSource;
    this.#sourceConfig = options.sourceConfig || {};
    this.#consoleConfig = options.consoleConfig || {};
    this.#readCatalog = options.readCatalog;
    this.#writeCatalog = options.writeCatalog;
    this.#logger = options.logger || console;
  }

  async sync() {
    this.#logger.info?.('retroarch.sync.start');
    const playlistsPath = trimSlash(this.#sourceConfig.playlists_path);

    // 1. List the playlists directory
    const entries = await this.#fileSource.list(playlistsPath);
    const playlists = entries.filter(entry => !entry.isDirectory && entry.name.endsWith('.lpl'));

    this.#logger.info?.('retroarch.sync.playlistsFetched', { count: playlists.length });

    // 2. Read and parse each playlist (RetroArch .lpl format: { items: [{ path, label, core_path }] })
    const games = {};
    /** Unencoded thumbnail path per game, for measuring below. */
    const thumbnailPaths = new Map();
    let totalGames = 0;

    for (const playlist of playlists) {
      const data = await this.#readPlaylist(`${playlistsPath}/${playlist.name}`, playlist.name);
      const items = data?.items || [];

      const consoleId = this.#resolveConsoleId(items[0]?.core_path, playlist.name);
      if (!consoleId) {
        this.#logger.warn?.('retroarch.sync.unknownCore', { playlist: playlist.name, core: items[0]?.core_path });
        continue;
      }

      // Playlist name (minus .lpl) is the RetroArch thumbnail directory name
      const playlistName = playlist.name.replace(/\.lpl$/, '');
      const thumbSubdir = this.#sourceConfig.thumbnail_subdir || 'Named_Boxarts';

      if (!games[consoleId]) games[consoleId] = [];
      for (const item of items) {
        const thumbnailName = this.#sanitizeThumbnailName(item.label);
        const game = {
          id: this.#slugify(item.label),
          title: item.label,
          rom: item.path,
          thumbnail: `${encodeURIComponent(playlistName)}/${thumbSubdir}/${encodeURIComponent(thumbnailName)}.png`,
          crc32: item.crc32
        };
        thumbnailPaths.set(game, `${playlistName}/${thumbSubdir}/${thumbnailName}.png`);
        games[consoleId].push(game);
      }

      totalGames += items.length;
    }

    // 2b. Save file timestamps (non-fatal)
    const savesPath = trimSlash(this.#sourceConfig.saves_path || DEFAULT_SAVES_PATH);
    const saveTimesMap = {};
    try {
      const saveFiles = await this.#fileSource.list(savesPath);
      for (const f of saveFiles) {
        if (f.isDirectory || !f.modifiedMs) continue;
        // Strip extension (.srm, .sav, .rtc) to get the ROM base name
        const baseName = f.name.replace(/\.(srm|sav|rtc|state\d*)$/i, '');
        // Keep the most recent timestamp per base name
        if (!saveTimesMap[baseName] || f.modifiedMs > saveTimesMap[baseName]) {
          saveTimesMap[baseName] = f.modifiedMs;
        }
      }
      this.#logger.info?.('retroarch.sync.savesFetched', { count: Object.keys(saveTimesMap).length });
    } catch (err) {
      this.#logger.warn?.('retroarch.sync.savesSkipped', { error: err.message, code: err.code });
    }

    // 2c. Measure thumbnails (non-fatal per game — leave thumbRatio undefined)
    const thumbsPath = trimSlash(this.#sourceConfig.thumbnails_path);
    const toMeasure = thumbsPath ? [...thumbnailPaths.entries()] : [];
    await runPool(toMeasure, MEASURE_CONCURRENCY, async ([game, relativePath]) => {
      try {
        const dims = await this.#measurePngDimensions(`${thumbsPath}/${relativePath}`);
        if (dims) game.thumbRatio = dims.height / dims.width;
      } catch { /* non-fatal */ }
    });
    this.#logger.info?.('retroarch.sync.thumbnailsMeasured', {
      measured: toMeasure.length,
      withRatio: Object.values(games).flat().filter(g => g.thumbRatio).length
    });

    // 2d. Match save timestamps to games by ROM filename
    let savesMatched = 0;
    for (const gameList of Object.values(games)) {
      for (const game of gameList) {
        // ROM path e.g. "/storage/emulated/0/Games/GB/Example Quest (UE) [S][!].gb"
        // Save file base name e.g. "Example Quest (UE) [S][!]"
        const romFile = game.rom.split('/').pop();
        const romBase = romFile.replace(/\.[^.]+$/, '');
        if (saveTimesMap[romBase]) {
          game.lastPlayed = new Date(saveTimesMap[romBase]).toISOString();
          savesMatched++;
        }
      }
    }
    this.#logger.info?.('retroarch.sync.savesMatched', { matched: savesMatched, total: totalGames });

    // 3. Preserve existing overrides
    const existingCatalog = this.#readCatalog() || {};
    const overrides = existingCatalog.overrides || {};

    // 4. Write catalog
    const catalog = {
      sync: {
        last_synced: new Date().toISOString(),
        game_count: totalGames
      },
      games,
      overrides
    };

    this.#writeCatalog(catalog);
    this.#logger.info?.('retroarch.sync.complete', { totalGames });

    return { synced: totalGames, errors: 0 };
  }

  /** Read one playlist, retrying twice; a playlist that cannot be read fails the sync. */
  async #readPlaylist(path, name) {
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const file = await this.#fileSource.read(path);
        return JSON.parse(file.bytes.toString('utf8'));
      } catch (err) {
        this.#logger.warn?.('retroarch.sync.retrying', { playlist: name, attempt: attempt + 1, error: err.message, code: err.code });
        if (attempt === 2) throw err;
        await new Promise(r => setTimeout(r, 500));
      }
    }
    return null;
  }

  async getStatus() {
    const catalog = this.#readCatalog();
    if (!catalog) return { lastSynced: null, itemCount: 0 };
    return {
      lastSynced: catalog.sync?.last_synced || null,
      itemCount: catalog.sync?.game_count || 0
    };
  }

  #resolveConsoleId(corePath, playlistName = '') {
    if (!corePath) return null;
    const coreFilename = corePath.split('/').pop();
    const matches = [];
    for (const [consoleId, cfg] of Object.entries(this.#consoleConfig)) {
      const cfgFilename = cfg.core?.split('/').pop();
      if (cfgFilename && cfgFilename === coreFilename) matches.push(consoleId);
    }
    if (matches.length === 0) return null;
    if (matches.length === 1) return matches[0];
    // Multiple consoles share same core (e.g. gb/gbc both use gambatte).
    // Disambiguate by matching console label against playlist name.
    // Prefer longest label match to avoid "Game Boy" matching "Game Boy Color".
    const plName = playlistName.replace(/\.lpl$/, '').toLowerCase();
    const labelMatches = matches
      .map(id => ({ id, label: this.#consoleConfig[id].label?.toLowerCase() || '' }))
      .filter(m => plName.includes(m.label))
      .sort((a, b) => b.label.length - a.label.length);
    return labelMatches.length ? labelMatches[0].id : matches[0];
  }

  #slugify(title) {
    return title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
  }

  /** RetroArch replaces &:/ with _ in thumbnail filenames */
  #sanitizeThumbnailName(label) {
    return label.replace(/[&:/]/g, '_');
  }

  /** Read a PNG from the device and take width/height from its IHDR chunk header */
  async #measurePngDimensions(path) {
    const { bytes: buf } = await this.#fileSource.read(path);
    // PNG signature (8 bytes) + IHDR length (4) + IHDR type (4) + width (4) + height (4) = 24 bytes
    if (buf.length < 24 || buf[0] !== 0x89 || buf[1] !== 0x50) return null;
    return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
  }
}

function trimSlash(path) {
  return path ? String(path).replace(/\/+$/, '') : path;
}

/** Run `work` over `items` with at most `limit` in flight. */
async function runPool(items, limit, work) {
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) await work(items[next++]);
  });
  await Promise.all(workers);
}

export default RetroArchSyncAdapter;
