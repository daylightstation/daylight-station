package dev.daylightstation.daylight.cap.mediaservice.shell;

import static org.junit.Assert.*;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.util.Arrays;
import java.util.List;

import org.junit.Test;

/**
 * Now playing's frame (2026-12-11) as a layout dump: the rows of each state in order, and the measures the
 * activity reads from NowPlayingFrame. There is no Robolectric here, so the activity's own source is read for
 * the elements that must be gone and the measures it must take from the frame.
 */
public class NowPlayingFrameTest {
    private static String activity() throws Exception {
        Path p = Paths.get("src/main/java/dev/daylightstation/daylight/cap/mediaservice/shell/NowPlayingActivity.java");
        return new String(Files.readAllBytes(p), StandardCharsets.UTF_8);
    }

    /** The order: where it plays, what it is, its state, the control, the settings; free space only above the art. */
    @Test public void playerRowsInOrder() {
        List<String> rows = NowPlayingFrame.rows(false, true, false);
        System.out.println("Now playing, Player: " + rows);
        assertEquals(Arrays.asList("header", "flex", "art", "course", "title", "episode", "status", "bar", "times",
                "transport", "bottom-row"), rows);
        assertEquals("the status line sits on the bar", rows.indexOf("status") + 1, rows.indexOf("bar"));
        assertEquals("free space only above the art", rows.indexOf("art") - 1, rows.indexOf("flex"));
    }

    @Test public void theAmberLineOnlyOnAMismatch() {
        assertFalse(NowPlayingFrame.rows(false, false, false).contains("speed-line"));
        List<String> rows = NowPlayingFrame.rows(false, false, true);
        System.out.println("Now playing, Player, rate mismatch: " + rows);
        assertEquals(rows.indexOf("times") + 1, rows.indexOf("speed-line"));
    }

    /** D-pad: the pad in the player's place, Vol − / Vol + under the context block; in Player the keys do it. */
    @Test public void padRowsCarryTheVolume() {
        List<String> rows = NowPlayingFrame.rows(true, true, false);
        System.out.println("Now playing, D-pad: " + rows);
        assertEquals(Arrays.asList("header", "flex", "art", "course", "title", "episode", "volume", "status", "pad"), rows);
        assertFalse(NowPlayingFrame.rows(false, true, false).contains("volume"));
        assertFalse(NowPlayingFrame.rows(true, false, false).contains("volume"));
    }

    @Test public void theToggleNamesTheOtherFace() {
        assertEquals("D-pad", NowPlayingFrame.padToggle(false));
        assertEquals("Player", NowPlayingFrame.padToggle(true));
    }

    /** One quiet row, sentence case; Quality only when it can change, and the rest share the width. */
    @Test public void theBottomRow() {
        List<NowPlayingFrame.Control> local = NowPlayingFrame.bottomRow(false, "2×", "Auto");
        System.out.println("Bottom row, this phone's video: " + local);
        assertEquals(4, local.size());
        List<NowPlayingFrame.Control> screen = NowPlayingFrame.bottomRow(false, "2×", "");
        System.out.println("Bottom row, a screen: " + screen);
        assertEquals(Arrays.asList("queue", "speed", "more"), Arrays.asList(screen.get(0).id, screen.get(1).id, screen.get(2).id));
        assertEquals("2×", screen.get(1).label);
        for (NowPlayingFrame.Control c : local) {
            assertFalse("no ALL-CAPS labels: " + c.label, c.label.matches("[A-Z]{2,}.*"));
        }
        assertEquals("Chapters", NowPlayingFrame.bottomRow(true, "1×", "").get(0).label);
    }

    /** One small type scale, a 20 dp margin, a 4 dp grid, 48 dp targets, 56 dp transport, one primary action. */
    @Test public void theMeasures() {
        assertEquals(Arrays.asList(12, 13, 15, 22), NowPlayingFrame.typeScale());
        assertEquals(20, NowPlayingFrame.MARGIN_DP);
        for (int dp : new int[] { NowPlayingFrame.MARGIN_DP, NowPlayingFrame.GAP_IN_GROUP_DP, NowPlayingFrame.GAP_BETWEEN_GROUPS_DP,
                NowPlayingFrame.GAP_STATUS_DP, NowPlayingFrame.TARGET_DP, NowPlayingFrame.TRANSPORT_DP, NowPlayingFrame.PLAY_DP,
                NowPlayingFrame.TARGET_GAP_DP, NowPlayingFrame.REMOTE_ART_MAX_DP })
            assertEquals(dp + " dp is on the 4 dp grid", 0, dp % 4);
        assertTrue(NowPlayingFrame.TARGET_DP >= 48);
        assertTrue(NowPlayingFrame.TRANSPORT_DP >= 56);
        assertTrue("play is the largest target", NowPlayingFrame.PLAY_DP > NowPlayingFrame.TRANSPORT_DP);
        assertTrue(NowPlayingFrame.TARGET_GAP_DP >= 8);
        assertTrue(NowPlayingFrame.GAP_BETWEEN_GROUPS_DP > NowPlayingFrame.GAP_IN_GROUP_DP);
    }

    /** The removed elements stay removed: the chips, the segmented switch, the strip, the spacer, the caps labels. */
    @Test public void theRemovedElementsAreGone() throws Exception {
        String src = activity();
        for (String gone : new String[] { "buildContextRow", "contextChip", "viewSeason", "viewShow", "padSwitch",
                "switchSide", "playerSide", "deckSpacer", "applyRemoteStrip", "REMOTE_STRIP_DP", "setFill(",
                "\"SPEED\"", "\"QUEUE\"", "\"QUALITY\"", "\"CHAPTERS\"", "\"elapsed\")", "chipWords",
                "setAutoSizeTextTypeUniformWithConfiguration(10, 14" })
            assertFalse("still in NowPlayingActivity: " + gone, src.contains(gone));
    }

    /** The player face's words take their sizes from the frame's scale, not the house type roles. */
    @Test public void thePlayerFaceUsesTheScale() throws Exception {
        String src = activity();
        for (String styled : new String[] {
                "npStyle(title, NowPlayingFrame.TITLE_SP", "npStyle(artistLine, NowPlayingFrame.SECONDARY_SP",
                "npStyle(albumLine, NowPlayingFrame.SECONDARY_SP", "npStyle(status, NowPlayingFrame.META_SP",
                "npStyle(elapsed, NowPlayingFrame.TIMES_SP", "npStyle(remaining, NowPlayingFrame.TIMES_SP",
                "npStyle(v, NowPlayingFrame.LABEL_SP", "npStyle(padToggle, NowPlayingFrame.LABEL_SP" })
            assertTrue("not styled from the scale: " + styled, src.contains(styled));
        assertTrue(src.contains("elapsed.setFontFeatureSettings(\"tnum\")"));
    }
}
