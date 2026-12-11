package dev.daylightstation.daylight.cap.mediaservice.shell;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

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
    /** Between rows of one group (the art and the context block; the bar and the transport). */
    static final int GAP_IN_GROUP_DP = 16;
    /** Between groups (what it is, then its state and the controls; the transport, then the settings row). */
    static final int GAP_BETWEEN_GROUPS_DP = 24;
    /** The status line to the bar it describes. */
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

    /** A screen's art: its own shape, centred, no taller than this. */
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

    // ── the order ──

    /** The rows of a course or a video top to bottom, the free space at {@link #FLEX}. */
    static final String HEADER = "header", FLEX = "flex", ART = "art", COURSE = "course", TITLE = "title",
            EPISODE = "episode", VOLUME = "volume", STATUS = "status", BAR = "bar", TIMES = "times",
            SPEED_LINE = "speed-line", TRANSPORT = "transport", BOTTOM_ROW = "bottom-row", PAD = "pad";

    /**
     * The rows of an episode's Now playing, top to bottom: where it plays, what it is, its state, the control,
     * the settings. Free space only above the art; the status line sits on the bar.
     *
     * @param padShown  a screen's D-pad is up (it takes the bar, transport and bottom row's place)
     * @param volume    the target has Vol − and Vol + (shown with the D-pad only)
     * @param mismatch  the target plays at another rate than wanted (the amber line under the times)
     */
    static List<String> rows(boolean padShown, boolean volume, boolean mismatch) {
        List<String> r = new ArrayList<>();
        Collections.addAll(r, HEADER, FLEX, ART, COURSE, TITLE, EPISODE);
        if (volumeButtons(volume, padShown)) r.add(VOLUME);
        r.add(STATUS);
        if (padShown) { r.add(PAD); return r; }
        Collections.addAll(r, BAR, TIMES);
        if (mismatch) r.add(SPEED_LINE);
        Collections.addAll(r, TRANSPORT, BOTTOM_ROW);
        return r;
    }
}
