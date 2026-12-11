package dev.daylightstation.daylight.cap.mediaservice.shell;

import static org.junit.Assert.*;

import org.json.JSONObject;
import org.junit.Test;

public class ContextBlockTest {
    private static final String SERIES = "{\"title\":\"Sample Courses\",\"season\":{\"number\":5,\"title\":\"Talking With Kids\",\"of\":5},"
            + "\"episode\":{\"number\":10,\"of\":31}}";

    private static ShowContext ctx(String json) throws Exception { return ShowContext.of(new JSONObject(json)); }

    /** The course over the title, then "Episode 10 of 31 · Talking With Kids"; the course and the season open their pages. */
    @Test public void anEpisodeSaysItsCourseAndItsPlaceAndBothLevelsOpen() throws Exception {
        ContextBlock b = ContextBlock.of(SeriesLine.parse(SERIES),
                ctx("{\"showId\":\"plex:800\",\"seasonId\":\"plex:801\",\"showTitle\":\"Sample Courses\",\"seasonTitle\":\"Talking With Kids\"}"), "");
        assertEquals("Sample Courses", b.course);
        assertEquals("Episode 10 of 31", b.place);
        assertEquals("Talking With Kids", b.detail);
        assertEquals("Episode 10 of 31 · Talking With Kids", b.episodeLine());
        assertTrue(b.courseOpens);
        assertTrue(b.seasonOpens);
    }

    /** A line opens only a level whose id the item names: one that could open nothing is plain text. */
    @Test public void aLineOpensOnlyWithItsId() throws Exception {
        ContextBlock b = ContextBlock.of(SeriesLine.parse(SERIES), ctx("{\"showId\":\"plex:800\"}"), "");
        assertTrue(b.courseOpens);
        assertFalse(b.seasonOpens);
        ContextBlock none = ContextBlock.of(SeriesLine.parse(SERIES), ShowContext.NONE, "");
        assertFalse(none.courseOpens);
        assertFalse(none.seasonOpens);
        assertTrue("the place alone still makes it an episode", none.episode());
    }

    /** A season the series line does not name is named by its own title; with neither there is nothing to tap. */
    @Test public void theSeasonWordsComeFromTheSeriesOrTheSeasonTitle() throws Exception {
        ContextBlock b = ContextBlock.of(SeriesLine.parse("{\"season\":{\"number\":2},\"episode\":{\"number\":4}}"),
                ctx("{\"showId\":\"plex:800\",\"seasonId\":\"plex:801\"}"), "");
        assertEquals("Season 2", b.detail);
        assertTrue(b.seasonOpens);
        assertEquals("", b.course);
        assertFalse("no course words, nothing to tap", b.courseOpens);
        ContextBlock titled = ContextBlock.of(null, ctx("{\"seasonId\":\"plex:801\",\"seasonTitle\":\"Year One\"}"), "");
        assertEquals("Year One", titled.episodeLine());
        assertTrue(titled.seasonOpens);
    }

    /** No series block: the course is the show's title or the by-line, and there is no place line. */
    @Test public void withoutASeriesTheCourseComesFromTheShowOrTheByLine() throws Exception {
        ContextBlock b = ContextBlock.of(null, ctx("{\"showId\":\"plex:800\",\"showTitle\":\"A Show\"}"), "Someone");
        assertEquals("A Show", b.course);
        assertEquals("", b.place);
        assertEquals("", b.detail);
        assertEquals("Someone", ContextBlock.of(null, ShowContext.NONE, "Someone").course);
        assertFalse(ContextBlock.of(null, ShowContext.NONE, "Someone").episode());
        assertTrue(b.episode());
    }

    /**
     * Every line that shows › opens a page (phone 366: the course and season chevrons were reported dead).
     * The mark and the tap read one rule (ContextBlock.tap), and the activity's two handlers go through it to
     * openContext; a line left over from the last item loses its mark while no block decides its taps.
     */
    @Test public void everyMarkedLineNavigates() throws Exception {
        String[] contexts = { "{\"showId\":\"plex:800\",\"seasonId\":\"plex:801\",\"showTitle\":\"Sample Courses\",\"seasonTitle\":\"Talking With Kids\"}",
                "{\"showId\":\"plex:800\"}", "{\"seasonId\":\"plex:801\",\"seasonTitle\":\"Year One\"}", "{}" };
        String[] series = { SERIES, null, "{\"season\":{\"number\":2},\"episode\":{\"number\":4}}" };
        int marked = 0;
        for (String c : contexts) for (String sr : series) for (String by : new String[] { "", "Someone" }) {
            ShowContext ctx = c.equals("{}") ? ShowContext.NONE : ctx(c);
            ContextBlock b = ContextBlock.of(sr == null ? null : SeriesLine.parse(sr), ctx, by);
            for (ContextBlock.Line line : ContextBlock.Line.values()) {
                if (!b.marked(line)) { assertEquals(ContextBlock.Opens.NONE, b.tap(line)); continue; }
                marked++;
                ContextBlock.Opens to = b.tap(line);
                assertEquals(line == ContextBlock.Line.COURSE ? ContextBlock.Opens.SHOW : ContextBlock.Opens.SEASON, to);
                // The page it opens has an id to open.
                assertFalse(c + " " + line, (to == ContextBlock.Opens.SHOW ? ctx.showId : ctx.seasonId).isEmpty());
            }
        }
        assertTrue("the fixtures mark some lines", marked > 4);
        assertEquals("Finlayson-Fife Courses", ContextBlock.unmarked("Finlayson-Fife Courses" + ContextBlock.MARK));
        assertEquals("Episode 12 of 31", ContextBlock.unmarked("Episode 12 of 31"));
    }

    /** The activity's handlers: each line's click goes through the block's tap to openContext, never to nothing. */
    @Test public void theHandlersOpenThePages() throws Exception {
        String src = new String(java.nio.file.Files.readAllBytes(java.nio.file.Paths.get(
                "src/main/java/dev/daylightstation/daylight/cap/mediaservice/shell/NowPlayingActivity.java")), java.nio.charset.StandardCharsets.UTF_8);
        assertTrue(src.contains("artistLine.setOnClickListener(v -> tapLine(ContextBlock.Line.COURSE, artistLine, \"artists\"))"));
        assertTrue(src.contains("albumLine.setOnClickListener(v -> tapLine(ContextBlock.Line.EPISODE, albumLine, \"albums\"))"));
        assertTrue("the context line's tap and mark are the block's", src.contains("b.contextTap()") && src.contains("block.contextTap()"));
        assertTrue(src.contains("case SHOW: openContext(false)") && src.contains("case SEASON: openContext(true)"));
        assertFalse("no hand-made mark", src.contains("b.append(\" \\u203a\")"));
    }

    /** phone 370: one context line, parent then place; it taps up to the parent it names. The course is not on it. */
    @Test public void theContextLineIsTheParentThenThePlace() throws Exception {
        ContextBlock b = ContextBlock.of(SeriesLine.parse(SERIES),
                ctx("{\"showId\":\"plex:800\",\"seasonId\":\"plex:801\",\"showTitle\":\"Sample Courses\",\"seasonTitle\":\"Talking With Kids\"}"), "");
        assertEquals(b.detail + ContextBlock.SEPARATOR + b.place, b.contextLine());
        assertFalse(b.contextLine().contains("Sample Courses"));
        assertEquals(ContextBlock.Opens.SEASON, b.contextTap());
        ContextBlock noSeason = ContextBlock.of(null, ctx("{\"showId\":\"plex:800\",\"showTitle\":\"A Show\"}"), "");
        assertEquals("A Show", noSeason.contextLine());
        assertEquals(ContextBlock.Opens.SHOW, noSeason.contextTap());
        assertEquals(ContextBlock.Opens.NONE, ContextBlock.of(null, ctx("{}"), "Someone").contextTap());
    }
}
