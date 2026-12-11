// __backend/src/1_adapters/content/media/youtube/youtubeFormats.mjs
/**
 * A YouTube video's formats (Piped's `/streams/<id>` answer) as the household's quality
 * ladder (`#shared/contracts/media/playbackQuality.mjs`), and the DASH manifest that plays
 * one rung. Pure: no I/O, no clock.
 *
 * YouTube sends sound and picture together only at 360p (the muxed stream `auto` plays).
 * Every other size is a picture-only DASH stream beside a sound-only one, so a rung plays
 * as a one-rung DASH manifest: one picture representation and one sound representation,
 * each a byte-range file (SegmentBase: its init and sidx ranges, which Piped reports).
 * Audio only is the same manifest with the sound alone.
 *
 * Reference: __docs/reference/player/playback-quality.md ("YouTube")
 */
import { QUALITY_RUNGS, qualityIdOf, qualityRung, rungOfFrame } from '#shared/contracts/media/playbackQuality.mjs';

/** The highest rung offered: the same ceiling Plex offers (DEFAULT_MAX_RESOLUTION). */
export const YOUTUBE_MAX_RUNG = '1080';
/** The format every non-auto option is delivered in (the phone opens it as DASH). */
export const YOUTUBE_RUNG_FORMAT = 'dash';

/** Picture codecs, most widely decoded first (H.264 everywhere; VP9 most places; AV1 last). */
const CODEC_RANK = [/^avc1/i, /^vp0?9/i, /^av01/i];

function codecRank(stream) {
  const codec = String(stream?.codec ?? '');
  const at = CODEC_RANK.findIndex((pattern) => pattern.test(codec));
  return at < 0 ? CODEC_RANK.length : at;
}

/** Whether Piped listed a mirror (the Odysee "LBRY" entry) rather than YouTube's own stream. */
export function isMirrorStream(stream) {
  if (!stream || typeof stream !== 'object') return true;
  if (String(stream.quality ?? '').toUpperCase() === 'LBRY') return true;
  try {
    const host = new URL(String(stream.url ?? '')).hostname;
    return /(^|\.)odycdn\.com$|(^|\.)odysee\.com$|(^|\.)lbry\.(com|tv)$/i.test(host);
  } catch {
    return false;
  }
}

const num = (value) => (Number.isFinite(Number(value)) ? Number(value) : null);

/** A stream a DASH manifest can address: a URL and its init and index byte ranges. */
function isAddressable(stream) {
  const initEnd = num(stream?.initEnd);
  const indexStart = num(stream?.indexStart);
  const indexEnd = num(stream?.indexEnd);
  return typeof stream?.url === 'string' && stream.url !== ''
    && initEnd != null && initEnd > 0 && indexStart != null && indexEnd != null && indexEnd > indexStart;
}

/** The rung a picture stream fills: its frame, else its quality label ("720p60" -> 720). */
function rungOfStream(stream) {
  const frame = rungOfFrame(stream?.width, stream?.height);
  if (frame) return frame;
  const label = String(stream?.quality ?? '').match(/^(\d{3,4})p/);
  return label ? qualityIdOf(label[1]) : null;
}

/**
 * The sound stream to play with: the original track (not a dub), else an English one, else
 * an untagged one; mp4 (AAC) before others, then the highest bitrate.
 * `{ addressable: true }` keeps only streams a DASH manifest can address.
 */
export function bestAudioStream(streams, { addressable = false } = {}) {
  const usable = (Array.isArray(streams) ? streams : []).filter((s) => s && (!addressable || isAddressable(s)));
  const mp4 = usable.filter((s) => String(s.mimeType ?? '').startsWith('audio/mp4'));
  const pool = mp4.length ? mp4 : usable;
  const best = (list) => [...list].sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0))[0] ?? null;
  return best(pool.filter((s) => s.audioTrackType === 'ORIGINAL'))
    ?? best(pool.filter((s) => String(s.audioTrackLocale ?? '').startsWith('en')))
    ?? best(pool.filter((s) => !s.audioTrackType))
    ?? best(pool);
}

/**
 * The ladder a video's formats make.
 * @param {object} data - Piped's `/streams/<id>` answer
 * @returns {{ rungs: Map<string, object>, audio: object|null, muxed: object|null, duration: number|null }}
 *   `rungs`: rung id -> the picture stream that plays it, best first, never above
 *   YOUTUBE_MAX_RUNG; empty when there is no addressable sound (a rung would be silent).
 *   `audio`: the addressable sound stream (audio only, and the sound beside every rung).
 *   `muxed`: the sound-and-picture stream `auto` plays.
 */
export function youtubeLadder(data) {
  const videoStreams = (data?.videoStreams ?? []).filter((s) => !isMirrorStream(s));
  const audio = bestAudioStream(data?.audioStreams, { addressable: true });
  const muxed = videoStreams.find((s) => !s.videoOnly && String(s.mimeType ?? '').startsWith('video/mp4'))
    ?? videoStreams.find((s) => !s.videoOnly) ?? null;
  const top = qualityRung(YOUTUBE_MAX_RUNG).height;
  const byRung = new Map();
  if (audio) {
    for (const stream of videoStreams) {
      if (!stream.videoOnly || !isAddressable(stream)) continue;
      const id = rungOfStream(stream);
      if (!id || qualityRung(id).height > top) continue;
      const held = byRung.get(id);
      if (!held || better(stream, held)) byRung.set(id, stream);
    }
  }
  const rungs = new Map(QUALITY_RUNGS.filter((r) => byRung.has(r.id)).map((r) => [r.id, byRung.get(r.id)]));
  const duration = num(data?.duration);
  return { rungs, audio, muxed, duration: duration && duration > 0 ? duration : null };
}

/** Within one rung: the more widely decoded codec, then the taller frame (240p over 144p), then the bitrate. */
function better(a, b) {
  const rank = codecRank(a) - codecRank(b);
  if (rank !== 0) return rank < 0;
  const height = (num(a.height) ?? 0) - (num(b.height) ?? 0);
  if (height !== 0) return height > 0;
  return (num(a.bitrate) ?? 0) > (num(b.bitrate) ?? 0);
}

/** The rung `auto` plays (the muxed stream's frame), or null when unknown. */
export function muxedRung(ladder) {
  return ladder?.muxed ? rungOfStream(ladder.muxed) : null;
}

/**
 * What a video announces (spec S5): `auto` first, then each rung it has, best first,
 * then audio only. Only `auto` when there is no rung and no addressable sound.
 */
export function youtubeQualityOptions(ladder) {
  const options = [{ id: 'auto' }];
  if (!ladder) return options;
  for (const id of ladder.rungs.keys()) options.push({ id, format: YOUTUBE_RUNG_FORMAT });
  if (ladder.audio) options.push({ id: 'audio', format: YOUTUBE_RUNG_FORMAT });
  return options;
}

/**
 * Which stream a request plays.
 * - `audio`: the sound alone.
 * - a rung, or `auto` with a `maxResolution` cap: the highest rung the video has at or
 *   below both (the lowest it has when all are above).
 * - `auto` with no cap: `{ kind: 'auto' }`, today's muxed stream.
 * @param {object|null} ladder - youtubeLadder()
 * @param {{ quality?: string, maxResolution?: string|number }} request
 * @returns {{ kind: 'auto' } | { kind: 'audio', audio } | { kind: 'rung', id, video, audio } | { kind: 'none', reason }}
 */
export function pickYouTubeRung(ladder, { quality = 'auto', maxResolution = null } = {}) {
  const asked = qualityIdOf(quality) ?? 'auto';
  const cap = maxResolution != null ? qualityIdOf(maxResolution) : null;
  if (asked === 'audio') {
    return ladder?.audio ? { kind: 'audio', audio: ladder.audio } : { kind: 'none', reason: 'no-audio-stream' };
  }
  const limits = [asked === 'auto' ? null : asked, cap && cap !== 'auto' && cap !== 'audio' ? cap : null]
    .filter(Boolean).map((id) => qualityRung(id).height);
  if (!limits.length) return { kind: 'auto' };
  if (!ladder || ladder.rungs.size === 0) {
    // A cap on `auto` that no rung can honour plays as today; an asked rung cannot.
    return asked === 'auto' ? { kind: 'auto' } : { kind: 'none', reason: 'no-dash-formats' };
  }
  const ceiling = Math.min(...limits);
  const ids = [...ladder.rungs.keys()];
  const id = ids.find((rung) => qualityRung(rung).height <= ceiling) ?? ids[ids.length - 1];
  return { kind: 'rung', id, video: ladder.rungs.get(id), audio: ladder.audio };
}

const xml = (value) => String(value)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function baseMime(stream, fallback) {
  const mime = String(stream?.mimeType ?? '').split(';')[0].trim();
  return mime || fallback;
}

function representation(stream, { id, proxyUrl, video }) {
  const attrs = [
    `id="${xml(id)}"`,
    stream.codec ? `codecs="${xml(stream.codec)}"` : null,
    `bandwidth="${Math.max(1, Math.round(num(stream.bitrate) ?? 1))}"`,
    video && num(stream.width) ? `width="${num(stream.width)}"` : null,
    video && num(stream.height) ? `height="${num(stream.height)}"` : null,
    video && num(stream.fps) ? `frameRate="${num(stream.fps)}"` : null,
  ].filter(Boolean).join(' ');
  return [
    `      <Representation ${attrs}>`,
    `        <BaseURL>${xml(proxyUrl(stream.url))}</BaseURL>`,
    `        <SegmentBase indexRange="${num(stream.indexStart)}-${num(stream.indexEnd)}">`,
    `          <Initialization range="${num(stream.initStart) ?? 0}-${num(stream.initEnd)}"/>`,
    '        </SegmentBase>',
    '      </Representation>',
  ].join('\n');
}

/**
 * A static, one-period DASH manifest of one picture stream (or none, for audio only) and
 * one sound stream. Each BaseURL is `proxyUrl(stream.url)`: the household's stream proxy,
 * so a player never fetches from YouTube directly.
 * @param {{ video?: object|null, audio: object, duration?: number|null, proxyUrl: (url: string) => string }} input
 */
export function youtubeDashManifest({ video = null, audio, duration = null, proxyUrl }) {
  if (!audio) throw new Error('youtubeDashManifest needs a sound stream');
  const seconds = num(duration);
  const sets = [];
  if (video) {
    sets.push([
      `    <AdaptationSet id="0" contentType="video" mimeType="${xml(baseMime(video, 'video/mp4'))}" subsegmentAlignment="true" subsegmentStartsWithSAP="1">`,
      representation(video, { id: `v${video.itag ?? 0}`, proxyUrl, video: true }),
      '    </AdaptationSet>',
    ].join('\n'));
  }
  const lang = audio.audioTrackLocale ? ` lang="${xml(String(audio.audioTrackLocale).split(/[-_]/)[0])}"` : '';
  sets.push([
    `    <AdaptationSet id="1" contentType="audio" mimeType="${xml(baseMime(audio, 'audio/mp4'))}"${lang} subsegmentAlignment="true" subsegmentStartsWithSAP="1">`,
    representation(audio, { id: `a${audio.itag ?? 0}`, proxyUrl, video: false }),
    '    </AdaptationSet>',
  ].join('\n'));
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<MPD xmlns="urn:mpeg:dash:schema:mpd:2011" profiles="urn:mpeg:dash:profile:isoff-on-demand:2011" type="static"'
      + `${seconds && seconds > 0 ? ` mediaPresentationDuration="PT${seconds}S"` : ''} minBufferTime="PT2S">`,
    '  <Period id="0" start="PT0S">',
    ...sets,
    '  </Period>',
    '</MPD>',
    '',
  ].join('\n');
}
