/**
 * Gateway for minting a playback stream from a configured media source (spec S1).
 *
 * mint({ contentId, quality, playbackRate?, startSec?, streamSessionId?, session?, caps?, tracks? })
 *   -> { kind: 'found', url, streamSessionId, deliveredQuality }
 *    | { kind: 'unsupported' } | { kind: 'not_found', reason } | { kind: 'transient', reason }
 *
 * `quality` is a ladder id, 'auto' or 'audio' (`#shared/contracts/media/playbackQuality.mjs`);
 * `deliveredQuality` is the rung the source will send, or 'source' when it sends the item as it is.
 * release({ streamSessionId }) -> { released: boolean } arrives with released sessions (Phase D).
 */
export class IPlaybackStreamGateway {
  async mint(_request) { throw new Error('IPlaybackStreamGateway.mint not implemented'); }
}

export default IPlaybackStreamGateway;
