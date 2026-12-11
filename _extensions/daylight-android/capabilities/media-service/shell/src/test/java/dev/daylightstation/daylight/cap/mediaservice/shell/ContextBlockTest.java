package dev.daylightstation.daylight.cap.mediaservice.shell;

import static org.junit.Assert.*;

import org.json.JSONObject;
import org.junit.Test;

public class ContextBlockTest {
    private static final String SERIES = "{\"title\":\"Sample Courses\",\"season\":{\"number\":5,\"title\":\"Talking With Kids\",\"of\":5},"
            + "\"episode\":{\"number\":10,\"of\":31}}";

    private static ShowContext ctx(String json) throws Exception { return ShowContext.of(new JSONObject(json)); }

    /** The approved frame: the course over the title, the place in the accent, then a chip for the season and the show by name. */
    @Test public void anEpisodeSaysItsCourseItsPlaceAndNamesBothChips() throws Exception {
        ContextBlock b = ContextBlock.of(SeriesLine.parse(SERIES),
                ctx("{\"showId\":\"plex:800\",\"seasonId\":\"plex:801\",\"showTitle\":\"Sample Courses\",\"seasonTitle\":\"Talking With Kids\"}"), "");
        assertEquals("Sample Courses", b.course);
        assertEquals("Episode 10 of 31", b.place);
        assertEquals("Talking With Kids", b.detail);
        assertEquals("Talking With Kids ›", b.seasonChip);
        assertEquals("Sample Courses ›", b.showChip);
    }

    /** A chip only for an id the item names: one that could open nothing is never drawn. */
    @Test public void aChipNeedsItsId() throws Exception {
        ContextBlock b = ContextBlock.of(SeriesLine.parse(SERIES), ctx("{\"showId\":\"plex:800\"}"), "");
        assertNull(b.seasonChip);
        assertEquals("the series names the show when the context does not", "Sample Courses ›", b.showChip);
        ContextBlock none = ContextBlock.of(SeriesLine.parse(SERIES), ShowContext.NONE, "");
        assertNull(none.seasonChip);
        assertNull(none.showChip);
    }

    /** A season with no title of its own is named as the series line names it; a nameless show is "Show". */
    @Test public void unnamedLevelsFallBackToPlainWords() throws Exception {
        ContextBlock b = ContextBlock.of(SeriesLine.parse("{\"season\":{\"number\":2},\"episode\":{\"number\":4}}"),
                ctx("{\"showId\":\"plex:800\",\"seasonId\":\"plex:801\"}"), "");
        assertEquals("Season 2 ›", b.seasonChip);
        assertEquals("Show ›", b.showChip);
        assertEquals("", b.course);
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
