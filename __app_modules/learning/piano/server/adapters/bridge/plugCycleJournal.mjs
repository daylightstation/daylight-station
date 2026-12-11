import { readFile, writeFileAtomic } from '#system/utils/FileIO.mjs';

/**
 * A plug cycle in flight, written down before the plug goes off and cleared once it
 * is back on. On 2026-12-09 a deploy restarted the backend during the 10 s "off" of a
 * piano plug cycle, the "on" never ran, and the piano sat unpowered until a person
 * noticed. On boot, `pending()` names any plug a restart left off.
 *
 * One small JSON file in the runtime cache: { "<entity>": { offAt, offMs } }.
 * Never throws: a journal that cannot be written must not stop a repair.
 */
export function createPlugCycleJournal({ file, logger = console } = {}) {
  if (!file) throw new Error('createPlugCycleJournal requires file');
  const read = () => {
    try { return JSON.parse(readFile(file)) || {}; } catch { return {}; }
  };
  const write = (data) => {
    try {
      writeFileAtomic(file, JSON.stringify(data));
    } catch (err) {
      logger.warn?.('piano.plug-journal.write-failed', { error: String(err?.message ?? err) });
    }
  };
  return {
    begin(entityId, offMs, now = Date.now()) { write({ ...read(), [entityId]: { offAt: now, offMs } }); },
    end(entityId) {
      const data = read();
      if (!(entityId in data)) return;
      delete data[entityId];
      write(data);
    },
    /** @returns {Array<{entityId:string, offAt:number, offMs:number}>} */
    pending() { return Object.entries(read()).map(([entityId, v]) => ({ entityId, ...v })); },
  };
}

export default createPlugCycleJournal;
