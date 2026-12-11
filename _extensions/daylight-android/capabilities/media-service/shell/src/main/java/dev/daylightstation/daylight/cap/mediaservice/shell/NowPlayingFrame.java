package dev.daylightstation.daylight.cap.mediaservice.shell;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;

import dev.daylightstation.daylight.shellkit.ThemeColors;

/**
 * Now playing's frame (2026-12-11), one place for its measures so the activity and its test read the same
 * numbers: the type scale, the page margin, the gaps, the touch targets, and the order of the rows for a
 * course or a video, here and on a screen. Calm by subtraction: no chips repeating the names, no axis
 * labels, no segmented switch, no coloured panels beside the art. Pure.
 */
final class NowPlayingFrame {
    private NowPlayingFrame() { }

    // ── the type scale (sp): nothing on Now playing's player face uses another size ──

    /** The title: the one primary text, bold. */
    static final int TITLE_SP = 22;
    /** The course, the episode line, the target's name, a sleeve's artist and album. */
    static final int SECONDARY_SP = 15;
    /** The status line, the target's state, the speed mismatch line: muted. */
    static final int META_SP = 13;
    /** Elapsed and time left, with tabular figures. */
    static final int TIMES_SP = 15;
    /** The bottom row's labels and the D-pad toggle: sentence case, never all caps. */
    static final int LABEL_SP = 12;

    /** The type scale, smallest first. */
    static List<Integer> typeScale() {
        List<Integer> s = new ArrayList<>();
        for (int sp : new int[] { LABEL_SP, META_SP, SECONDARY_SP, TIMES_SP, TITLE_SP }) if (!s.contains(sp)) s.add(sp);
        Collections.sort(s);
        return s;
    }

    // ── space (dp), on the 4 dp grid ──

    /** The one horizontal margin, for every row. */
    static final int MARGIN_DP = 20;
    /** Between rows of one group (the media and the context block; the bar and the transport). */
    static final int GAP_IN_GROUP_DP = 16;
    /** Between groups (what it is, then its state and the controls; the transport, then the settings row). */
    static final int GAP_BETWEEN_GROUPS_DP = 24;
    /** The status line to the bar it describes (and the D-pad). */
    static final int GAP_STATUS_DP = 8;

    // ── touch targets (dp) ──

    /** Every tappable element, the course and season lines included. */
    static final int TARGET_DP = 48;
    /** Previous, next, back 10 and forward 10. */
    static final int TRANSPORT_DP = 56;
    /** Play / pause: the one primary action, the largest target on the screen. */
    static final int PLAY_DP = 84;
    /** At least this between two targets side by side. */
    static final int TARGET_GAP_DP = 8;

    // ── the art ──

    /** A screen's art: full bleed, its own shape, no taller than this (cropped to it). */
    static final int REMOTE_ART_MAX_DP = 200;

    // ── the header's toggle ──

    /** The header's D-pad toggle: it names the face it switches to. */
    static String padToggle(boolean padShown) { return padShown ? "Player" : "D-pad"; }

    /** Vol − and Vol + on the page: only with the D-pad up (the hardware keys set the volume in Player). */
    static boolean volumeButtons(boolean targetHasVolume, boolean padShown) { return targetHasVolume && padShown; }

    // ── the bottom row ──

    /** One control of the bottom row: its label (sentence case) and whether it has an icon before it. */
    static final class Control {
        final String id, label;
        Control(String id, String label) { this.id = id; this.label = label; }
        @Override public String toString() { return id + "(" + label + ")"; }
    }

    /**
     * The bottom row of a course, a book or a video: Queue (or Chapters), the speed ("2×"), the quality when
     * the target reports one it can change, and More. Every control an icon and a short label, the same fill,
     * even widths.
     */
    static List<Control> bottomRow(boolean chapters, String speed, String quality) {
        List<Control> row = new ArrayList<>();
        row.add(new Control("queue", chapters ? "Chapters" : "Queue"));
        row.add(new Control("speed", speed));
        if (quality != null && !quality.isEmpty()) row.add(new Control("quality", quality));
        row.add(new Control("more", "More"));
        return row;
    }

    // ── the kinds of item ──

    /**
     * What Now playing shows, for its context block: a film (a video that is not an episode), an episode of a
     * course or a show, a music track, a talk or a book (long spoken word).
     */
    enum Face { MOVIE, EPISODE, MUSIC, SPOKEN }

    /** The face of an item: an episode before anything else, then a video, then long spoken word, else music. */
    static Face face(boolean video, boolean episode, boolean longForm) {
        if (episode) return Face.EPISODE;
        if (video) return Face.MOVIE;
        return longForm ? Face.SPOKEN : Face.MUSIC;
    }

    /** "1990 · 1 h 43 min": a film's one line under its title (no cast). Either half alone; "" for neither. */
    static String movieLine(int year, long durationMs) {
        String length = durationMs >= 60_000 ? RowLine.spokenLength(durationMs / 1000) : "";
        String y = year > 0 ? String.valueOf(year) : "";
        if (y.isEmpty()) return length;
        return length.isEmpty() ? y : y + ContextBlock.SEPARATOR + length;
    }

    /** The size of the lines under the title: a film's year and length are meta (13 sp); the rest secondary (15 sp). */
    static int detailSp(Face f) { return f == Face.MOVIE ? META_SP : SECONDARY_SP; }

    // ── the media: full bleed ──

    /**
     * The media's box in px, {@code {width, height}}: the window's full width (no side margin), the media's own
     * shape ({@code ratio} is height over width), no taller than {@code avail} or {@code cap} (0: none). A
     * picture that is drawn (a cover, a still, a poster) stays full width and is cropped to the box when the
     * height runs out, so nothing letterboxes; a live video's surface keeps its shape and narrows instead.
     */
    static int[] mediaBox(int width, int avail, float ratio, boolean liveVideo, int cap) {
        int maxH = avail <= 0 ? Integer.MAX_VALUE : avail;
        if (cap > 0) maxH = Math.min(maxH, cap);
        int full = Math.round(width * ratio);
        if (full <= maxH) return new int[] { width, full };
        if (!liveVideo) return new int[] { width, maxH };
        int w = Math.min(width, Math.round(maxH / ratio));
        return new int[] { w, Math.round(w * ratio) };
    }

    /** The fullscreen button on the video's bottom-end corner: 48 dp, 8 dp in, on a dark disc that reads on any frame. */
    static final int FULLSCREEN_DP = 48;
    static final int FULLSCREEN_INSET_DP = 8;
    /** Black at 45 %. */
    static final int FULLSCREEN_BACKING = 0x73000000;

    // ── colour ──

    /** The most the art may tint the page and the status bar (dark theme); a light page takes less. */
    static final double TINT_MAX = 0.12;
    static final double TINT_LIGHT = 0.08;

    /**
     * The page (and the status bar): the base background with at most {@link #TINT_MAX} of the cover's colour.
     * Only the page: no control, and nothing that can be pressed, takes a colour from the art.
     */
    static int pageColor(int base, int cover, boolean dark) {
        if (cover == dev.daylightstation.daylight.shellkit.CoverColor.NONE) return base;
        return ThemeColors.mix(base, cover | 0xff000000, dark ? TINT_MAX : TINT_LIGHT);
    }

    /** The play disc: always the app's accent (never the cover's), so it reads the same on every item. */
    static int disc(ThemeColors app) { return app.primary; }

    /** The glyph on the disc: the ink that reads on the accent. */
    static int discInk(ThemeColors app) { return app.onPrimary; }

    // ── the transport ──

    /**
     * Next with nothing after it in the queue (no next item, no next chapter) is hidden, never greyed; its place
     * is kept (INVISIBLE) so play stays put. Previous is always there: it restarts the item.
     */
    static boolean nextShown(boolean somethingNext) { return somethingNext; }

    // ── the order ──

    /** The rows of Now playing top to bottom; the leftover height at {@link #FLEX}, between the media and the block. */
    static final String HEADER = "header", FLEX = "flex", MEDIA = "media", COURSE = "course", TITLE = "title",
            EPISODE = "episode", DETAIL = "detail", ARTIST = "artist", ALBUM = "album", QUALITY = "quality",
            BOOK = "book", AUTHOR = "author", CHAPTER = "chapter", VOLUME = "volume", STATUS = "status", BAR = "bar",
            TIMES = "times", RAIL = "rail", SPEED_LINE = "speed-line", TRANSPORT = "transport",
            BOTTOM_ROW = "bottom-row", ICON_ROW = "icon-row", PAD = "pad";

    /** The context block to the status line (reserved, so nothing moves when it speaks). */
    static final int GAP_BLOCK_STATUS_DP = 8;

    /** One row and the space above it. */
    static final class Row {
        final String id;
        final int gapAboveDp;
        Row(String id, int gapAboveDp) { this.id = id; this.gapAboveDp = gapAboveDp; }
        @Override public String toString() { return gapAboveDp == 0 ? id : "+" + gapAboveDp + " " + id; }
    }

    /** The context block's rows for a face, top to bottom. */
    static List<String> context(Face f) {
        switch (f) {
            case MOVIE: return Arrays.asList(TITLE, DETAIL);
            case EPISODE: return Arrays.asList(COURSE, TITLE, EPISODE);
            case MUSIC: return Arrays.asList(TITLE, ARTIST, ALBUM, QUALITY);
            default: return Arrays.asList(TITLE, BOOK, AUTHOR, CHAPTER);
        }
    }

    /**
     * Now playing's rows on this phone or a screen, top to bottom, with the space above each: the header, the
     * media straight under it (full bleed), the leftover height, then the stack anchored to the bottom of the
     * screen for thumb reach: the context block, the status line, the bar and its times, the transport, the
     * bottom row. Nothing opens up between the block and the bar, and nothing under the bottom row.
     *
     * @param padShown  a screen's D-pad is up (it takes the bar, transport and bottom row's place)
     * @param volume    the target has Vol − and Vol + (shown with the D-pad only)
     * @param mismatch  the target plays at another rate than wanted (the amber line under the times)
     */
    static List<Row> rows(Face f, boolean padShown, boolean volume, boolean mismatch) {
        List<Row> r = new ArrayList<>();
        r.add(new Row(HEADER, 0));
        r.add(new Row(MEDIA, 0));
        r.add(new Row(FLEX, 0));
        boolean first = true;
        for (String line : context(f)) { r.add(new Row(line, first ? GAP_IN_GROUP_DP : 0)); first = false; }
        if (volumeButtons(volume, padShown)) r.add(new Row(VOLUME, 0));
        r.add(new Row(STATUS, GAP_BLOCK_STATUS_DP));
        if (padShown) {
            r.add(new Row(PAD, GAP_STATUS_DP));
        } else {
            r.add(new Row(BAR, GAP_STATUS_DP));
            r.add(new Row(TIMES, 0));
            if (mismatch) r.add(new Row(SPEED_LINE, 0));
            if (f == Face.SPOKEN) r.add(new Row(RAIL, 0));
            r.add(new Row(TRANSPORT, GAP_IN_GROUP_DP));
            r.add(new Row(f == Face.MUSIC ? ICON_ROW : BOTTOM_ROW, GAP_BETWEEN_GROUPS_DP));
        }
        return r;
    }

    /** The rows' names alone. */
    static List<String> ids(List<Row> rows) {
        List<String> out = new ArrayList<>();
        for (Row row : rows) out.add(row.id);
        return out;
    }
}
