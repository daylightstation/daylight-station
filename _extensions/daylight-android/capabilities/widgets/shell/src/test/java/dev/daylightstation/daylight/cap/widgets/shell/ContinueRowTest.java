package dev.daylightstation.daylight.cap.widgets.shell;

import static org.junit.Assert.*;

import org.json.JSONObject;
import org.junit.Test;

public class ContinueRowTest {
    @Test public void aBooksRowSaysItsPartAndWhatIsLeftInTheBook() throws Exception {
        JSONObject row = new JSONObject().put("contentId", "plex:500").put("playContentId", "plex:502")
                .put("title", "Henry VI Part 3").put("subtitle", "William Shakespeare")
                .put("partIndex", 2).put("partCount", 5).put("playhead", 600).put("duration", 1500).put("remainingSec", 5400);
        assertEquals("William Shakespeare · Part 2 of 5 · 1 h 30 min left", ContinueRow.line(row));
        assertTrue(ContinueRow.grouped(row));
    }

    @Test public void aSingleItemSaysOnlyWhatIsLeftAndNeverItsTitleTwice() throws Exception {
        JSONObject row = new JSONObject().put("contentId", "plex:600").put("playContentId", "plex:600")
                .put("title", "Snakes").put("subtitle", "Snakes").put("playhead", 300).put("duration", 3000);
        assertEquals("45 min left", ContinueRow.line(row));
        assertFalse(ContinueRow.grouped(row));
    }

    @Test public void aRowWithNoKnownLengthStatesNoTimeLeft() throws Exception {
        JSONObject row = new JSONObject().put("contentId", "plex:700").put("playContentId", "plex:701")
                .put("title", "A Book").put("subtitle", "An Author").put("partIndex", 1).put("partCount", 2).put("playhead", 100).put("duration", 0);
        assertEquals("An Author · Part 1 of 2", ContinueRow.line(row));
        JSONObject single = new JSONObject().put("contentId", "plex:710").put("playContentId", "plex:710").put("title", "T").put("subtitle", "An Author");
        assertEquals("An Author", ContinueRow.line(single));
    }

    @Test public void theReviewRowCountsTheOlderItems() {
        assertEquals("", ContinueRow.reviewLabel(0));
        assertEquals("Review 1 older item", ContinueRow.reviewLabel(1));
        assertEquals("Review 3 older items", ContinueRow.reviewLabel(3));
    }

    @Test public void aTextCollectionSaysItsChapterAsThePayloadWordsIt() throws Exception {
        JSONObject row = new JSONObject().put("title", "Alma").put("subtitle", "Book of Mormon").put("partIndex", 32).put("partCount", 63)
                .put("remainingSec", 90_000).put("textLine", "Chapter 32 of 63 · 6 min left in chapter");
        assertEquals("Chapter 32 of 63 · 6 min left in chapter", ContinueRow.progress(row));
        assertEquals("Book of Mormon · Chapter 32 of 63 · 6 min left in chapter", ContinueRow.line(row));
    }

    private static JSONObject office() throws Exception {
        return new JSONObject().put("id", "fleet:office-tv").put("name", "Office Screen").put("shortName", "Office").put("preposition", "in");
    }

    /** A row left on another device names it at the end of the second line; a tap opens that device's view. */
    @Test public void aRowLeftOnAScreenSaysWhereAndATapShowsThatScreen() throws Exception {
        JSONObject row = new JSONObject().put("contentId", "plex:500").put("playContentId", "plex:502")
                .put("title", "Henry VI Part 3").put("subtitle", "William Shakespeare")
                .put("partIndex", 2).put("partCount", 5).put("playhead", 600).put("duration", 1500).put("remainingSec", 5400)
                .put("device", office()).put("deviceState", "paused");
        assertEquals("William Shakespeare · Part 2 of 5 · 1 h 30 min left · In office", ContinueRow.line(row));
        assertEquals("In office", ContinueRow.place(row));
        assertEquals(ContinueRow.Tap.SHOW_DEVICE, ContinueRow.tap(row));
        assertEquals("office-tv", ContinueRow.targetOf(row));
        assertEquals("Office Screen", ContinueRow.targetNameOf(row));
        // The screen has it (paused): Resume on this phone is a move from there; the ids it may hold.
        assertTrue(ContinueRow.resumeHereMoves(row));
        assertEquals("plex:502,plex:500", ContinueRow.pullIds(row));
    }

    @Test public void yamlTrueIsOnAndAnIdleScreenIsAPlainResume() throws Exception {
        JSONObject row = new JSONObject().put("contentId", "plex:600").put("playContentId", "plex:600")
                .put("title", "Snakes").put("playhead", 300).put("duration", 3000)
                .put("device", new JSONObject().put("id", "fleet:yellow-room-tablet").put("shortName", "Piano").put("preposition", true))
                .put("deviceState", "idle");
        assertEquals("45 min left · On piano", ContinueRow.line(row));
        assertFalse(ContinueRow.resumeHereMoves(row));
        assertEquals("yellow-room-tablet", ContinueRow.targetOf(row));
        // A browser screen keeps its whole id (the screens list names it so).
        row.getJSONObject("device").put("id", "browser:abc");
        assertEquals("browser:abc", ContinueRow.targetOf(row));
    }

    @Test public void noDeviceIsTodaysRow() throws Exception {
        JSONObject row = new JSONObject().put("contentId", "plex:600").put("playContentId", "plex:600")
                .put("title", "Snakes").put("playhead", 300).put("duration", 3000);
        assertEquals("45 min left", ContinueRow.line(row));
        assertEquals("", ContinueRow.place(row));
        assertEquals(ContinueRow.Tap.RESUME_HERE, ContinueRow.tap(row));
        assertFalse(ContinueRow.resumeHereMoves(row));
    }

    @Test public void aWatchingRowSaysWhereToo() throws Exception {
        JSONObject row = new JSONObject().put("contentId", "plex:5").put("subtitle", "S1 · E2 · 20 min left").put("device", office());
        assertEquals("S1 · E2 · 20 min left · In office", WatchingRows.line(row));
        assertEquals("In office", WatchingRows.line(new JSONObject().put("device", office())));
        assertEquals("Up next", WatchingRows.line(new JSONObject().put("subtitle", "Up next")));
    }

    /** Four cards across: (content − 3 gutters) / 4, about 74 dp on a 360 dp phone (328 dp of content). */
    @Test public void fourCardsFitAcrossTheContentWidth() {
        assertEquals(73, ContinueRow.cardDp(328, 12));
        assertEquals(4, dev.daylightstation.daylight.shellkit.Shelf.fits(328, ContinueRow.cardDp(328, 12), 12));
        assertEquals(1, ContinueRow.cardDp(0, 12));
    }

    /** The cover keeps its own ratio inside the square, the longer edge at the side; unknown is the square. */
    @Test public void theCoverKeepsItsRatioCappedAtTheSquare() {
        assertArrayEquals(new int[] { 200, 200 }, ContinueRow.coverSize(200, 0, 0));
        assertArrayEquals(new int[] { 200, 200 }, ContinueRow.coverSize(200, 600, 600));
        assertArrayEquals(new int[] { 200, 113 }, ContinueRow.coverSize(200, 1600, 900));
        assertArrayEquals(new int[] { 133, 200 }, ContinueRow.coverSize(200, 400, 600));
    }
}
