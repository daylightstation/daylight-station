/**
 * Gateway for minting a playback stream from a configured media source (spec S1).
 *
 * mint({ contentId, quality, playbackRate?, startSec?, streamSessionId?, session?, caps?, tracks? })
 *   -> { kind: 'found', url, streamSessionId, deliveredQuality }
 *    | { kind: 'found', document: { contentType, body }, streamSessionId, deliveredQuality }
 *      (a manifest the source minted itself, answered as the response body: YouTube's DASH)
 *    | { kind: 'unsupported' } | { kind: 'not_found', reason } | { kind: 'transient', reason }
 *
 * `quality` is a ladder id, 'auto' or 'audio' (`#shared/contracts/media/playbackQuality.mjs`);
 * `deliveredQuality` is the rung the source will send, or 'source' when it sends the item as it is.
 * release({ streamSessionId, contentId? }) -> { released: boolean, providerKeys: string[] }
 *   Ends the stream at the item's source when it can (spec S4). `providerKeys` are the names
 *   the proxy will see the stream by; a source that cannot release answers released: false.
 */
export class IPlaybackStreamGateway {
  async mint(_request) { throw new Error('IPlaybackStreamGateway.mint not implemented'); }
  async release(_request) { throw new Error('IPlaybackStreamGateway.release not implemented'); }
}

export default IPlaybackStreamGateway;
