/**
 * A hand-written Piped `/streams/<id>` answer for tests: invented ids, hosts and byte
 * ranges, shaped like the real one (picture-only DASH streams in three codecs, a muxed
 * 360p stream, an Odysee mirror listed first, an original and a dubbed sound track).
 */
const url = (itag) => `https://pipedproxy.example/videoplayback?id=fixture&itag=${itag}&expire=1&sig=a%26b`;
const ranges = (initEnd, indexEnd) => ({ initStart: 0, initEnd, indexStart: initEnd + 1, indexEnd });

export const PIPED_STREAMS = Object.freeze({
  title: 'Fixture lecture',
  uploader: 'Fixture channel',
  thumbnailUrl: 'https://img.example/fixture.jpg',
  duration: 754,
  videoStreams: [
    { quality: 'LBRY', videoOnly: false, mimeType: 'video/mp4', url: 'https://player.odycdn.com/v6/streams/fixture.mp4' },
    { itag: 399, quality: '1080p', videoOnly: true, mimeType: 'video/mp4', codec: 'av01.0.08M.08', width: 1920, height: 1080, fps: 30, bitrate: 2_100_000, url: url(399), ...ranges(699, 2100) },
    { itag: 248, quality: '1080p', videoOnly: true, mimeType: 'video/webm', codec: 'vp9', width: 1920, height: 1080, fps: 30, bitrate: 2_600_000, url: url(248), ...ranges(219, 3100) },
    { itag: 137, quality: '1080p', videoOnly: true, mimeType: 'video/mp4', codec: 'avc1.640028', width: 1920, height: 1080, fps: 30, bitrate: 4_300_000, url: url(137), ...ranges(740, 2876) },
    { itag: 136, quality: '720p', videoOnly: true, mimeType: 'video/mp4', codec: 'avc1.4d401f', width: 1280, height: 720, fps: 30, bitrate: 2_300_000, url: url(136), ...ranges(738, 2874) },
    { itag: 135, quality: '480p', videoOnly: true, mimeType: 'video/mp4', codec: 'avc1.4d401e', width: 854, height: 480, fps: 30, bitrate: 1_100_000, url: url(135), ...ranges(738, 2874) },
    { itag: 134, quality: '360p', videoOnly: true, mimeType: 'video/mp4', codec: 'avc1.4d401e', width: 640, height: 360, fps: 30, bitrate: 600_000, url: url(134), ...ranges(737, 2873) },
    { itag: 133, quality: '240p', videoOnly: true, mimeType: 'video/mp4', codec: 'avc1.4d4015', width: 426, height: 240, fps: 30, bitrate: 250_000, url: url(133), ...ranges(737, 2873) },
    { itag: 160, quality: '144p', videoOnly: true, mimeType: 'video/mp4', codec: 'avc1.4d400c', width: 256, height: 144, fps: 30, bitrate: 110_000, url: url(160), ...ranges(736, 2872) },
    { itag: 18, quality: '360p', videoOnly: false, mimeType: 'video/mp4', codec: 'avc1.42001E, mp4a.40.2', width: 640, height: 360, fps: 30, bitrate: 500_000, url: url(18) },
  ],
  audioStreams: [
    { itag: 140, quality: '128 kbps', mimeType: 'audio/mp4', codec: 'mp4a.40.2', audioTrackType: 'DUBBED', audioTrackLocale: 'de', bitrate: 129_000, url: url('140-de'), ...ranges(631, 1500) },
    { itag: 140, quality: '128 kbps', mimeType: 'audio/mp4', codec: 'mp4a.40.2', audioTrackType: 'ORIGINAL', audioTrackLocale: 'en-US', bitrate: 130_000, url: url(140), ...ranges(631, 1510) },
    { itag: 251, quality: '160 kbps', mimeType: 'audio/webm', codec: 'opus', audioTrackType: 'ORIGINAL', audioTrackLocale: 'en-US', bitrate: 150_000, url: url(251), ...ranges(265, 1600) },
  ],
});
