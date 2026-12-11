/**
 * A hand-written `yt-dlp -J` answer for tests: invented ids, hosts and sizes, shaped like
 * a 2026 run (no muxed format; picture-only DASH in H.264, VP9 and AV1; HLS variants and
 * storyboards beside them; DRC sound variants; no byte ranges anywhere).
 */
const url = (itag) => `https://rr1---sn-fixture.googlevideo.example/videoplayback?expire=1&itag=${itag}&id=fixture`;
const hls = (itag) => `https://manifest.googlevideo.example/api/manifest/hls_playlist/itag/${itag}/index.m3u8`;
const dashVideo = (format_id, vcodec, width, height, fps, tbr, ext = 'mp4') => ({
  format_id, ext, protocol: 'https', vcodec, acodec: 'none', width, height, fps, tbr, vbr: tbr, abr: 0,
  format_note: `${height}p${fps > 30 ? fps : ''}`, container: ext === 'mp4' ? 'mp4_dash' : 'webm_dash', url: url(format_id),
});
const dashAudio = (format_id, acodec, ext, tbr, extra = {}) => ({
  format_id, ext, protocol: 'https', vcodec: 'none', acodec, tbr, abr: tbr, vbr: 0, language: 'en', format_note: 'medium',
  container: `${ext}_dash`, url: url(format_id), ...extra,
});

export const YTDLP_INFO = Object.freeze({
  id: 'Fx7uR2sQ0aB',
  title: 'Fixture lecture',
  thumbnail: 'https://img.example/fixture.jpg',
  duration: 754,
  is_live: false,
  formats: [
    { format_id: 'sb0', ext: 'mhtml', protocol: 'mhtml', vcodec: 'none', acodec: 'none', width: 320, height: 180, url: 'https://i.ytimg.example/sb/0.jpg' },
    { format_id: '233', ext: 'mp4', protocol: 'm3u8_native', vcodec: 'none', acodec: null, language: 'en', url: hls(233) },
    dashAudio('140-drc', 'mp4a.40.2', 'm4a', 129.5, { format_note: 'medium, DRC' }),
    dashAudio('251', 'opus', 'webm', 150.1),
    dashAudio('140', 'mp4a.40.2', 'm4a', 129.5),
    dashVideo('160', 'avc1.4D400C', 256, 144, 30, 57.2),
    dashVideo('133', 'avc1.4D4015', 426, 240, 30, 123.8),
    dashVideo('134', 'avc1.4D401E', 640, 360, 30, 250.1),
    { ...dashVideo('231', 'avc1.4D401F', 854, 480, 30, 1323.3), protocol: 'm3u8_native', url: hls(231) },
    dashVideo('135', 'avc1.4D401F', 854, 480, 30, 405.6),
    dashVideo('244', 'vp9', 854, 480, 30, 517.3, 'webm'),
    dashVideo('298', 'avc1.4D4020', 1280, 720, 60, 2016.8),
    dashVideo('398', 'av01.0.08M.08', 1280, 720, 60, 877.8),
    dashVideo('299', 'avc1.64002A', 1920, 1080, 60, 3557.8),
    dashVideo('401', 'av01.0.13M.08', 3840, 2160, 60, 8844.3),
  ],
});

/** The first bytes of a DASH mp4: ftyp (24), moov (700), then the sidx header (size 1500). */
export function dashMp4Head({ moov = 700, sidx = 1500 } = {}) {
  const bytes = new Uint8Array(24 + moov + 64);
  const view = new DataView(bytes.buffer);
  const box = (at, size, type) => {
    view.setUint32(at, size);
    for (let i = 0; i < 4; i += 1) bytes[at + 4 + i] = type.charCodeAt(i);
  };
  box(0, 24, 'ftyp');
  box(24, moov, 'moov');
  box(24 + moov, sidx, 'sidx');
  return bytes;
}
