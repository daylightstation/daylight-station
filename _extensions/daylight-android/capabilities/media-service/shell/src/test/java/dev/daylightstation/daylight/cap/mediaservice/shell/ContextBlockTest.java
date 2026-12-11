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
}
