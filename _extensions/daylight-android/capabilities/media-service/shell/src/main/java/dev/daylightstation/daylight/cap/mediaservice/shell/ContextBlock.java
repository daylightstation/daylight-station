package dev.daylightstation.daylight.cap.mediaservice.shell;

/**
 * Now playing's context block for an episode, the same on this phone and on a screen it controls: the
 * course (muted) over the title, then the place ("Episode 10 of 31", in the accent) and the season after
 * it, then a chip for the season and one for the show, each by its own name ("Talking With Kids ›").
 * A chip is offered only when the item names that level's id (a chip that could open nothing is never
 * drawn). Pure.
 */
final class ContextBlock {
    static final String CHEVRON = " ›";

    /** The course or show over the title; "" for none. */
    final String course;
    /** "Episode 10 of 31", or "" when the item has no series block. */
    final String place;
    /** What follows the place: the season as the series line says it; "" for none. */
    final String detail;
    /** "Talking With Kids ›", "Sample Courses ›"; null when that level has no id. */
    final String seasonChip, showChip;

    private ContextBlock(String course, String place, String detail, String seasonChip, String showChip) {
        this.course = course;
        this.place = place;
        this.detail = detail;
        this.seasonChip = seasonChip;
        this.showChip = showChip;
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
        String detail = series == null ? "" : series.season();
        String seasonChip = c.hasSeason() ? first(c.seasonTitle, detail, "Season") + CHEVRON : null;
        String showChip = c.hasShow() ? first(c.showTitle, seriesTitle, "Show") + CHEVRON : null;
        return new ContextBlock(course, place, detail, seasonChip, showChip);
    }

    /** Whether this item is an episode: it has a place, or a level to open. */
    boolean episode() { return !place.isEmpty() || seasonChip != null || showChip != null; }

    private static String first(String... words) {
        for (String w : words) if (w != null && !w.trim().isEmpty()) return w.trim();
        return "";
    }
}
