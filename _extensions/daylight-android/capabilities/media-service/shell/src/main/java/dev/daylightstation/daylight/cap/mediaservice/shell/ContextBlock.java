package dev.daylightstation.daylight.cap.mediaservice.shell;

/**
 * Now playing's context block for an episode, the same on this phone and on a screen it controls
 * (the frame of 2026-12-11): the course (muted) over the title, then "Episode 10 of 31 · Talking With
 * Kids". The course line opens the show's page and the season after the place opens the season's,
 * each only when the item names that level's id (a line that could open nothing is plain text).
 * There are no chips under it: they repeated the two lines above them. Pure.
 */
final class ContextBlock {
    /** The course or show over the title; "" for none. */
    final String course;
    /** "Episode 10 of 31", or "" when the item has no series block. */
    final String place;
    /** What follows the place: the season as the series line names it, else the season's own title; "" for none. */
    final String detail;
    /** The course line opens the show's page: the item names the show's id and there is a course to tap. */
    final boolean courseOpens;
    /** The season words open the season's page: the item names the season's id and there are words to tap. */
    final boolean seasonOpens;

    private ContextBlock(String course, String place, String detail, boolean courseOpens, boolean seasonOpens) {
        this.course = course;
        this.place = place;
        this.detail = detail;
        this.courseOpens = courseOpens;
        this.seasonOpens = seasonOpens;
    }

    /**
     * @param series the item's series block (null for none)
     * @param ctx    the item's show and season ids and titles
     * @param by     the item's by-line, the course when nothing else names it
     */
    static ContextBlock of(SeriesLine series, ShowContext ctx, String by) {
        ShowContext c = ctx == null ? ShowContext.NONE : ctx;
        String seriesTitle = series == null ? "" : series.title;
        String course = first(seriesTitle, c.showTitle, by);
        String place = series == null ? "" : series.place();
        String detail = first(series == null ? "" : series.season(), c.hasSeason() ? c.seasonTitle : "");
        return new ContextBlock(course, place, detail, c.hasShow() && !course.isEmpty(), c.hasSeason() && !detail.isEmpty());
    }

    /** Whether this item is an episode: it has a place, or a level to open. */
    boolean episode() { return !place.isEmpty() || courseOpens || seasonOpens; }

    /** The episode line: "Episode 10 of 31 · Talking With Kids", the place alone, or the season alone. */
    String episodeLine() {
        if (place.isEmpty()) return detail;
        return detail.isEmpty() ? place : place + SEPARATOR + detail;
    }

    /**
     * The context line over the title (phone 370): the parent, then the place, "How to Talk to Kids · Episode 2 of
     * 31". The parent is the season (or the series line's season words), else the course; the grandparent is the
     * course page's, not this screen's.
     */
    String contextLine() {
        String parent = detail.isEmpty() ? course : detail;
        if (place.isEmpty()) return parent;
        return parent.isEmpty() ? place : parent + SEPARATOR + place;
    }

    /** Where a tap on the context line goes: up to the parent it names (the season, else the show). */
    Opens contextTap() {
        if (!detail.isEmpty()) return seasonOpens ? Opens.SEASON : Opens.NONE;
        return courseOpens ? Opens.SHOW : Opens.NONE;
    }

    /** Between the place and the season. */
    static final String SEPARATOR = " · ";

    /** The two lines of an episode's block that may open a page. */
    enum Line { COURSE, EPISODE }

    /** Where a tap on a line goes: the show's page, the season's page, or nowhere. */
    enum Opens { SHOW, SEASON, NONE }

    /** Where a tap on {@code line} goes. The one rule for the mark and the handler alike. */
    Opens tap(Line line) {
        if (line == Line.COURSE) return courseOpens ? Opens.SHOW : Opens.NONE;
        return seasonOpens ? Opens.SEASON : Opens.NONE;
    }

    /** Whether {@code line} shows " ›": exactly when a tap on it opens a page (no mark on a line that opens nothing). */
    boolean marked(Line line) { return tap(line) != Opens.NONE; }

    /** The mark after a line that opens a page. */
    static final String MARK = " \u203a";

    /**
     * {@code words} without a trailing mark: a line left from an item that opened a page, shown while the next
     * one starts (when no block decides its taps), must not promise a page it cannot open.
     */
    static String unmarked(CharSequence words) {
        String w = words == null ? "" : words.toString();
        return w.endsWith(MARK) ? w.substring(0, w.length() - MARK.length()) : w;
    }

    private static String first(String... words) {
        for (String w : words) if (w != null && !w.trim().isEmpty()) return w.trim();
        return "";
    }
}
