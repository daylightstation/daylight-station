package dev.daylightstation.daylight.cap.mediaservice.shell;

import static org.junit.Assert.*;

import org.json.JSONObject;
import org.junit.Test;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

public class ItemPageTest {
    private static final String DOT = " · ";

    // ── the measures ──

    @Test public void theTypeScaleIsFourSizes() {
        assertEquals(Arrays.asList(12, 13, 15, 22), ItemPage.typeScale());
    }

    @Test public void everyTappableElementIsAtLeast48dpAndThePrimaryIsTheTallest() {
        assertTrue(ItemPage.TARGET_DP >= 48);
        assertTrue(ItemPage.PRIMARY_DP >= 48);
        assertTrue("a course row is a full list row", ItemPage.ROW_DP >= 56);
        assertTrue(ItemPage.PRIMARY_DP > ItemPage.TARGET_DP);
    }

    @Test public void everySpaceIsOnThe4dpGrid() {
        for (int dp : new int[] { ItemPage.MARGIN_DP, ItemPage.GAP_IN_GROUP_DP, ItemPage.GAP_BETWEEN_GROUPS_DP, ItemPage.GAP_BUTTONS_DP,
                ItemPage.TARGET_DP, ItemPage.PRIMARY_DP, ItemPage.ROW_DP, ItemPage.ART_RADIUS_DP, ItemPage.PROGRESS_DP }) {
            assertEquals(dp + " dp", 0, dp % 4);
        }
    }

    @Test public void thePageSitsAtOne20dpMarginWhateverTheWindowGives() {
        assertEquals(4, ItemPage.insetDp(16));
        assertEquals(0, ItemPage.insetDp(24));
        assertEquals(20, ItemPage.insetDp(0));
    }

    // ── the art ──

    @Test public void aStillIsFullWidthAt16by9() {
        assertArrayEquals(new int[] { 352, 198 }, ItemPage.artSize(352, 1920, 1080));
        assertArrayEquals("before the picture: a still's shape", new int[] { 352, 198 }, ItemPage.artSize(352, 0, 0));
    }

    @Test public void aPosterKeepsItsShapeAndGivesUpWidthNotHeight() {
        int[] size = ItemPage.artSize(352, 1000, 1500);
        assertEquals(ItemPage.ART_MAX_HEIGHT_DP, size[1]);
        assertEquals(240, size[0]);
        assertEquals(1000 / 1500f, size[0] / (float) size[1], 0.01f);
    }

    @Test public void theProgressLineIsThePlaceOverTheLengthAndNothingWhenWatched() {
        assertEquals(0.5f, ItemPage.progress(960, 1920, false), 0.001f);
        assertEquals(0f, ItemPage.progress(960, 1920, true), 0f);
        assertEquals(0f, ItemPage.progress(0, 1920, false), 0f);
        assertEquals(0f, ItemPage.progress(960, 0, false), 0f);
        assertEquals(1f, ItemPage.progress(3000, 1920, false), 0f);
    }

    // ── the facts line ──

    @Test public void theFactsLineIsLengthThenYear() {
        assertEquals("32 min" + DOT + "2023", ItemPage.facts(1925, 0, false, "2023", ""));
    }

    @Test public void aBegunItemSaysWhatIsLeft() {
        assertEquals("18 min left" + DOT + "2023", ItemPage.facts(1925, 860, false, "2023", ""));
    }

    @Test public void aWatchedItemSaysWatchedInPlaceOfItsLength() {
        assertEquals("Watched" + DOT + "2023", ItemPage.facts(1925, 0, true, "2023", ""));
        assertEquals("a place on a watched item is not said", "Watched" + DOT + "2023", ItemPage.facts(1925, 860, true, "2023", ""));
    }

    @Test public void aFilmAddsItsContentRatingAndAMissingFieldIsLeftOut() {
        assertEquals("1 h 42 min" + DOT + "2011" + DOT + "PG", ItemPage.facts(6120, 0, false, "2011", "PG"));
        assertEquals("2011", ItemPage.facts(0, 0, false, "2011", null));
        assertEquals("", ItemPage.facts(0, 0, false, "0", ""));
    }

    @Test public void aClockSaysMinutesAndSecondsAndHoursOnlyWhenThereAreSome() {
        assertEquals("14:20", ItemPage.clock(860));
        assertEquals("0:05", ItemPage.clock(5));
        assertEquals("1:02:03", ItemPage.clock(3723));
    }

    // ── the primary button ──

    @Test public void notBegunIsPlay() {
        ItemPage.Button b = ItemPage.primary(false, false, 0, 1f, "Ep");
        assertEquals(ItemPage.Primary.PLAY, b.does);
        assertEquals("Play", b.label);
        assertEquals("", b.speed);
        assertEquals("Play Ep", b.spoken);
    }

    @Test public void begunIsResumeAtItsPlace() {
        ItemPage.Button b = ItemPage.primary(false, false, 860, 1f, "Ep");
        assertEquals(ItemPage.Primary.RESUME, b.does);
        assertEquals("Resume at 14:20", b.label);
        assertEquals("Resume Ep at 14:20", b.spoken);
    }

    @Test public void watchedIsPlayAgainEvenWithAPlace() {
        ItemPage.Button b = ItemPage.primary(false, true, 860, 1f, "Ep");
        assertEquals(ItemPage.Primary.PLAY_AGAIN, b.does);
        assertEquals("Play again", b.label);
    }

    @Test public void theMiniPlayersOwnItemIsOpenPlayerWithNoSpeed() {
        ItemPage.Button b = ItemPage.primary(true, false, 860, 2f, "Ep");
        assertEquals(ItemPage.Primary.OPEN_PLAYER, b.does);
        assertEquals("Open player", b.label);
        assertEquals("", b.speed);
    }

    @Test public void aRememberedSpeedOtherThan1xIsSaidOnTheButton() {
        ItemPage.Button b = ItemPage.primary(false, false, 860, 2f, "Ep");
        assertEquals("at 2×", b.speed);
        assertEquals("Resume Ep at 14:20, at 2×", b.spoken);
        assertEquals("at 1.25×", ItemPage.primary(false, false, 0, 1.25f, "Ep").speed);
        assertEquals("1×: nothing to say", "", ItemPage.primary(false, false, 0, 1f, "Ep").speed);
        assertEquals("not known yet", "", ItemPage.primary(false, false, 0, -1f, "Ep").speed);
    }

    // ── the episode line and the list's words ──

    private static SeriesLine course() throws Exception {
        return SeriesLine.parse(new JSONObject("{\"title\":\"Finlayson-Fife Courses\",\"season\":{\"number\":5,\"title\":\"How to Talk to Kids\",\"of\":5},"
                + "\"episode\":{\"number\":12,\"of\":31}}"));
    }

    @Test public void theEpisodeLineIsThePlaceAndTheSeasonApart() throws Exception {
        assertArrayEquals(new String[] { "Episode 12 of 31", "How to Talk to Kids" }, ItemPage.episodeLine(course()));
        assertArrayEquals(new String[] { "", "" }, ItemPage.episodeLine(null));
    }

    @Test public void aNamedSeasonIsACourseANumberedOneASeason() throws Exception {
        assertEquals("In this course", ItemPage.listHeading(course()));
        SeriesLine numbered = SeriesLine.parse(new JSONObject("{\"title\":\"Show\",\"season\":{\"number\":2,\"title\":\"Season 2\"},\"episode\":{\"number\":3}}"));
        assertEquals("In this season", ItemPage.listHeading(numbered));
        assertEquals("In this season", ItemPage.listHeading(null));
    }

    @Test public void seeAllCountsTheSeasonWhenKnown() {
        assertEquals("See all 31", ItemPage.seeAll(31));
        assertEquals("See all", ItemPage.seeAll(0));
    }

    @Test public void aRowSaysItsNumberAndTitleAndItsLengthOrState() {
        assertEquals("12. The Goal", ItemPage.rowTitle(12, "The Goal"));
        assertEquals("The Goal", ItemPage.rowTitle(0, "The Goal"));
        assertEquals("32 min", ItemPage.rowState(1925, 0, false));
        assertEquals("18 min left", ItemPage.rowState(1925, 860, false));
        assertEquals("Watched", ItemPage.rowState(1925, 860, true));
        assertEquals("", ItemPage.rowState(0, 0, false));
    }

    // ── the neighbour window ──

    private static List<String> ids(int n) {
        List<String> out = new ArrayList<>();
        for (int i = 1; i <= n; i++) out.add("plex:" + i);
        return out;
    }

    @Test public void theWindowIsTwoBeforeAndFiveAfter() {
        ItemPage.Window w = ItemPage.window(ids(31), "plex:12");
        assertEquals(9, w.from);       // episodes 10 and 11
        assertEquals(17, w.to);        // up to episode 17
        assertEquals(11, w.current);
        assertTrue(w.shows());
    }

    @Test public void atTheStartTheRoomBeforeGoesAfter() {
        ItemPage.Window w = ItemPage.window(ids(31), "plex:1");
        assertEquals(0, w.from);
        assertEquals(8, w.to);
        assertEquals(0, w.current);
    }

    @Test public void atTheEndTheRoomAfterGoesBefore() {
        ItemPage.Window w = ItemPage.window(ids(31), "plex:30");
        assertEquals(31, w.to);
        assertEquals(23, w.from);
        assertEquals(29, w.current);
    }

    @Test public void aShortSeasonShowsAllOfIt() {
        ItemPage.Window w = ItemPage.window(ids(4), "plex:2");
        assertEquals(0, w.from);
        assertEquals(4, w.to);
    }

    @Test public void noWindowWhenThisOneIsNotThereOrAlone() {
        assertFalse(ItemPage.window(ids(31), "plex:99").shows());
        assertFalse(ItemPage.window(ids(1), "plex:1").shows());
        assertFalse(ItemPage.window(null, "plex:1").shows());
        assertFalse(ItemPage.window(ids(3), "").shows());
    }

    @Test public void aRowsNumberIsItsEpisodeFact() throws Exception {
        assertEquals(12, ItemPage.episodeOf(new JSONObject().put("episode", 12)));
        assertEquals(0, ItemPage.episodeOf(new JSONObject()));
    }
}
