import { DaylightAPI } from '../../../../../../frontend/src/lib/api.mjs';

const withUser = (path, userId) => userId ? `${path}?user=${encodeURIComponent(userId)}` : path;

/** Unified transport client. Games name their records; the HTTP grammar stays shared. */
export function createPianoGameClient(gameId, { logger = null, moveTimeoutMs = 4000 } = {}) {
  const base = `api/v1/piano-games/${gameId}`;
  async function safe(label, request) {
    try { return await request; } catch (error) {
      logger?.warn?.(`${gameId}.${label}.failed`, { message: error.message });
      return null;
    }
  }
  return {
    readConfig: (userId) => safe('config-read', DaylightAPI(withUser(`${base}/config`, userId))),
    writeConfig: (userId, config) => safe('config-write', DaylightAPI(withUser(`${base}/config`, userId), config, 'PUT')),
    readLadder: (userId) => safe('ladder-read', DaylightAPI(withUser(`${base}/ladder`, userId))),
    async requestMove({ transcript, level, gameSessionId, userId }) {
      let timer;
      const request = safe('move', DaylightAPI(
        withUser(`${base}/move`, userId), { transcript, level, gameId: gameSessionId }, 'POST',
      ));
      const deadline = new Promise((resolve) => {
        timer = setTimeout(() => {
          logger?.warn?.(`${gameId}.move.timeout`, { gameSessionId, timeoutMs: moveTimeoutMs });
          resolve(null);
        }, moveTimeoutMs);
      });
      try { return await Promise.race([request, deadline]); } finally { clearTimeout(timer); }
    },
    requestDialogue: ({ sessionId, ply, level, playerSide, transcript, dialogue = [], userId }) => safe(
      'dialogue',
      DaylightAPI(withUser(`${base}/dialogue`, userId), {
        sessionId, ply, level, playerSide, transcript, dialogue,
      }, 'POST'),
    ),
    saveGame: (userId, record) => safe('record', DaylightAPI(withUser(`${base}/games`, userId), record, 'POST')),
    archiveGame: (record) => safe('archive', DaylightAPI(`${base}/history`, record, 'POST')),
    // The chess resume contract, for a game the server keeps unfinished boards
    // of: refresh the server's copy, the same on the way out of the page, and
    // read back the one game this player resumes.
    saveProgress: (record) => safe('progress', DaylightAPI(`${base}/progress`, record, 'POST')),
    beaconProgress(record) {
      try {
        if (typeof navigator === 'undefined' || typeof navigator.sendBeacon !== 'function') return false;
        const blob = new Blob([JSON.stringify(record)], { type: 'application/json' });
        return navigator.sendBeacon(`/${base}/progress`, blob);
      } catch (error) {
        logger?.warn?.(`${gameId}.progress.beacon-failed`, { message: error.message });
        return false;
      }
    },
    /**
     * `{ game, window_days }`, or null when the server could not be asked —
     * "none" and "could not ask" are different answers (see chooseResumeSource).
     */
    async fetchResumable(userId) {
      const body = await safe('resumable', DaylightAPI(`${base}/users/${encodeURIComponent(userId)}/resumable`));
      return body && typeof body === 'object' && 'game' in body ? body : null;
    },
  };
}

export default createPianoGameClient;
