package dev.daylightstation.daylight.cap.widgets.shell;

import org.json.JSONObject;

/**
 * The words of a Continue listening row on the Play tab (lookup spec §13): one row per book,
 * so its line says which part it is in and what is left in the whole book
 * ("William Shakespeare · Part 2 of 5 · 1 h 30 min left"), and the one-time review row's
 * label for older entries. Pure.
 */
final class ContinueRow {
    private ContinueRow() { }

    /** What is left: in the book when home says (remainingSec), else in the part. */
    static long leftSeconds(JSONObject row) {
        if (row.has("remainingSec")) return Math.max(0, row.optLong("remainingSec"));
        return Math.max(0, row.optLong("duration") - row.optLong("playhead"));
    }

    /** "Part 2 of 5 · 1 h 30 min left", or the time left alone for a single item. */
    static String progress(JSONObject row) {
        // A text collection's own words, from the payload ("Chapter 32 of 63 · 6 min left in chapter", readalong spec 8.4).
        if (!row.optString("textLine", "").isEmpty()) return row.optString("textLine");
        // No length known (no remaining time and no duration): no time is said, never "under a minute".
        boolean known = row.has("remainingSec") || row.optLong("duration") > 0;
        String left = known ? PhoneHomeActivity.timeLeft(leftSeconds(row)) : "";
        int n = row.optInt("partIndex", 0), of = row.optInt("partCount", 0);
        String part = n > 0 && of > 1 ? "Part " + n + " of " + of : "";
        return part.isEmpty() ? left : left.isEmpty() ? part : part + " · " + left;
    }

    /** The row's second line: the author (never the title again), then the progress, then where it was left ("In office"). */
    static String line(JSONObject row) {
        String by = row.optString("subtitle", ""), title = row.optString("title", "");
        String p = progress(row);
        String said = by.isEmpty() || by.equalsIgnoreCase(title) ? p : p.isEmpty() ? by : by + " · " + p;
        return withPlace(said, row);
    }

    /** {@code line} with " · In office" when home says the row was left on another device. */
    static String withPlace(String line, JSONObject row) {
        String place = place(row);
        if (place.isEmpty()) return line == null ? "" : line;
        return line == null || line.isEmpty() ? place : line + " · " + place;
    }

    /** "In office" (PlaceLabel) for a row home says was left on another device; "" for none (or this phone). */
    static String place(JSONObject row) {
        return dev.daylightstation.daylight.shellkit.PlaceLabel.of(row == null ? null : row.optJSONObject("device"));
    }

    /** What a tap on a Continue row does: resume here (no device, or this phone), or show that device's Now playing. */
    enum Tap { RESUME_HERE, SHOW_DEVICE }

    static Tap tap(JSONObject row) {
        return place(row).isEmpty() || targetOf(row).isEmpty() ? Tap.RESUME_HERE : Tap.SHOW_DEVICE;
    }

    /** The device as Now playing names a target: a devices.yml key for "fleet:" ids, any other screen id whole; "" for none. */
    static String targetOf(JSONObject row) {
        JSONObject d = row == null ? null : row.optJSONObject("device");
        String id = d == null ? "" : d.optString("id", "");
        return id.startsWith("fleet:") ? id.substring("fleet:".length()) : id;
    }

    /** The device's full name (Now playing's target name). */
    static String targetNameOf(JSONObject row) {
        JSONObject d = row == null ? null : row.optJSONObject("device");
        return d == null ? "" : d.optString("name", targetOf(row));
    }

    /**
     * Resume on this phone is a move (the device paused, this phone at its place) when that device has
     * the item now, playing or paused; otherwise it is a plain resume here from where home has it.
     */
    static boolean resumeHereMoves(JSONObject row) {
        String state = row == null ? "" : row.optString("deviceState", "");
        return !targetOf(row).isEmpty() && ("playing".equals(state) || "paused".equals(state));
    }

    /** The ids a device's session may hold for this row (its part, then its book), comma-joined, for the pull. */
    static String pullIds(JSONObject row) {
        String play = row.optString("playContentId", ""), cid = row.optString("contentId", "");
        if (play.isEmpty() || play.equals(cid)) return cid;
        return cid.isEmpty() ? play : play + "," + cid;
    }

    /** How many Continue cards fit across the shelf's content width (owner, 2026-12-11). */
    static final int CARDS_ACROSS = 4;

    /**
     * A Continue card's width (= its cover box's side) in dp: four across the content width with three
     * gutters between them, (content − 3 × gutter) / 4: about 74 dp on a 360 dp phone. Never under 1.
     */
    static int cardDp(int contentDp, int gutterDp) {
        return Math.max(1, (contentDp - (CARDS_ACROSS - 1) * gutterDp) / CARDS_ACROSS);
    }

    /**
     * The cover inside its {@code side} square box: the picture's own ratio, the longer edge at the side
     * (a wide picture full width and shorter, a tall one full height and narrower); the whole square when
     * the picture's size is not known (no art yet: the placeholder fills the box). {width, height}.
     */
    static int[] coverSize(int side, int pictureW, int pictureH) {
        if (side <= 0) return new int[] { 0, 0 };
        if (pictureW <= 0 || pictureH <= 0) return new int[] { side, side };
        if (pictureW >= pictureH) return new int[] { side, Math.max(1, Math.round(side * pictureH / (float) pictureW)) };
        return new int[] { Math.max(1, Math.round(side * pictureW / (float) pictureH)), side };
    }

    /** "Review 3 older items" (the one-time row), or "" for none. */
    static String reviewLabel(int count) {
        if (count <= 0) return "";
        return "Review " + count + (count == 1 ? " older item" : " older items");
    }

    /** Whether the row is a book's part (its page is the book's own id; no lookup needed). */
    static boolean grouped(JSONObject row) {
        String play = row.optString("playContentId", "");
        return !play.isEmpty() && !play.equals(row.optString("contentId"));
    }
}
