package dev.daylightstation.daylight.cap.mediaservice.shell;

import static org.junit.Assert.*;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Paths;

import org.junit.Test;

/** Phone 381, minimize/maximize: the morph's geometry, its release rule and its symmetry. */
public class MiniMorphTest {
    // A 1080 x 2340 window; the cover 1000 square under the header; the mini bar 1080 x 198 at the bottom.
    private static final MiniMorph.Box PAGE = new MiniMorph.Box(0, 0, 1080, 2340);
    private static final MiniMorph.Box COVER = new MiniMorph.Box(40, 200, 1040, 1200);
    private static final MiniMorph.Box TITLE = new MiniMorph.Box(60, 1500, 1020, 1580);
    private static final int[] BAR = MiniMorph.estimatedBar(1080, 2340, 3f);
    private static final MiniMorph M = new MiniMorph(COVER, MiniMorph.Box.of(BAR, 4), PAGE, MiniMorph.Box.of(BAR, 0),
            TITLE, MiniMorph.Box.of(BAR, 8), 0, 24, 0, 72);

    @Test public void theEstimatedBarIsWhereTheRailDrawsIt() {
        assertEquals("66 dp tall at the bottom", 2340 - 198, BAR[1]);
        assertEquals(2340, BAR[3]);
        assertEquals("the cover 12 dp in", 36, BAR[4]);
        assertEquals("44 dp square", 132, BAR[6] - BAR[4]);
        assertEquals(132, BAR[7] - BAR[5]);
        assertTrue("the title right of the cover", BAR[8] > BAR[6]);
    }

    @Test public void atZeroItIsTheFullPlayer() {
        MiniMorph.Frame f = M.at(0f);
        assertTrue(f.cover.near(COVER, 0.01f));
        assertTrue(f.page.near(PAGE, 0.01f));
        assertTrue(f.title.near(TITLE, 0.01f));
        assertEquals(1f, f.content, 0f);
        assertEquals(1f, f.reveal, 0f);
        assertEquals(0f, f.pageCorner, 0f);
        assertEquals(0f, f.coverCorner, 0f);
    }

    @Test public void halfwayEveryRectIsHalfwayAndThePageHasFaded() {
        MiniMorph.Frame f = M.at(0.5f);
        MiniMorph.Box bar = MiniMorph.Box.of(BAR, 0), cover = MiniMorph.Box.of(BAR, 4);
        assertEquals((COVER.l + cover.l) / 2, f.cover.l, 0.01f);
        assertEquals((COVER.t + cover.t) / 2, f.cover.t, 0.01f);
        assertEquals((COVER.width() + cover.width()) / 2, f.cover.width(), 0.01f);
        assertEquals((PAGE.t + bar.t) / 2, f.page.t, 0.01f);
        assertEquals("the bottom stays at the bottom", 2340f, f.page.b, 0.01f);
        assertEquals("the controls are gone by 40 %", 0f, f.content, 0f);
        assertEquals("the page and copies still show: the screen is never empty", 1f, f.reveal, 0f);
        assertEquals("the corners round most halfway", 72f, f.pageCorner, 0.01f);
        assertEquals(12f, f.coverCorner, 0.01f);
    }

    @Test public void atOneItIsTheMiniBarAndRevealsTheRealOne() {
        MiniMorph.Frame f = M.at(1f);
        assertTrue(f.cover.toString(), f.cover.near(MiniMorph.Box.of(BAR, 4), 0.01f));
        assertTrue(f.page.near(MiniMorph.Box.of(BAR, 0), 0.01f));
        assertTrue(f.title.near(MiniMorph.Box.of(BAR, 8), 0.01f));
        assertEquals(0f, f.content, 0f);
        assertEquals("faded to the real bar beneath, in the same place", 0f, f.reveal, 0f);
        assertEquals("the bar's corner", 0f, f.pageCorner, 0.01f);
        assertEquals(24f, f.coverCorner, 0.01f);
        assertEquals("clamped", 0f, M.at(1.7f).reveal, 0f);
        assertTrue(M.at(-1f).page.near(PAGE, 0.01f));
    }

    /** Phone 382: the card stays solid until the bar; its colour goes to the bar's; the title hands over before. */
    @Test public void theCardStaysOneObjectUntilTheBar() {
        for (float p = 0f; p < MiniMorph.REVEAL_FROM; p += 0.05f) assertEquals(1f, M.at(p).reveal, 0f);
        assertEquals(0f, M.at(0f).fill, 0f);
        assertEquals(0.5f, M.at(0.5f).fill, 0.0001f);
        assertEquals(1f, M.at(1f).fill, 0f);
        assertEquals(1f, M.at(MiniMorph.TITLE_FADE_FROM).words, 0.0001f);
        assertEquals("no ghost title over the bar", 0f, M.at(MiniMorph.TITLE_GONE).words, 0.0001f);
        assertTrue("gone before the card reveals the real title", MiniMorph.TITLE_GONE <= MiniMorph.REVEAL_FROM);
    }

    /** Phone 382: this phone's rail then the Living Room TV's; its Now playing ends on the second rail, by screen coordinates. */
    @Test public void twoRailsTheScreenRailIsTheTarget() {
        dev.daylightstation.daylight.shellkit.MiniBounds.clear();
        int[] phone = { 0, 1650, 1080, 1848, 36, 1680, 168, 1812, 204, 1686, 756, 1752 };
        int[] screen = { 0, 1848, 1080, 2046, 36, 1878, 168, 2010, 204, 1884, 756, 1950 };
        dev.daylightstation.daylight.shellkit.MiniBounds.record("local", phone, 0);
        dev.daylightstation.daylight.shellkit.MiniBounds.record("livingroom-tv", screen, 0);
        dev.daylightstation.daylight.shellkit.MiniBounds.record("local", phone, 0);
        int[] bar = dev.daylightstation.daylight.shellkit.MiniBounds.of("livingroom-tv");
        MiniMorph m = new MiniMorph(COVER, MiniMorph.Box.of(bar, 4), PAGE, MiniMorph.Box.of(bar, 0), TITLE, MiniMorph.Box.of(bar, 8), 0, 24, 0, 72);
        MiniMorph.Frame end = m.at(1f);
        assertEquals("the cover lands on the second rail's cover", 1878f, end.cover.t, 0f);
        assertEquals(36f, end.cover.l, 0f);
        assertEquals(1848f, end.page.t, 0f);
        assertEquals(2046f, end.page.b, 0f);
        assertTrue("never the phone's rail", end.page.t > 1650f);
        // Tapping that rail grows from the same bounds: the open's first frame is this end frame.
        assertTrue(m.at(1f).cover.near(MiniMorph.Box.of(screen, 4), 0f));
        dev.daylightstation.daylight.shellkit.MiniBounds.clear();
    }

    @Test public void theRevealIsOnlyAtTheEnd() {
        assertEquals(1f, M.at(MiniMorph.REVEAL_FROM).reveal, 0.0001f);
        assertEquals(0.5f, M.at((MiniMorph.REVEAL_FROM + 1f) / 2).reveal, 0.0001f);
        for (float p = 0f; p < MiniMorph.REVEAL_FROM; p += 0.05f) assertEquals("never an empty frame", 1f, M.at(p).reveal, 0f);
    }

    @Test public void theDragFollowsTheFinger() {
        float travel = BAR[1];
        assertEquals(0f, M.progress(0), 0f);
        assertEquals(0.5f, M.progress(travel / 2), 0.0001f);
        assertEquals(1f, M.progress(travel * 2), 0f);
        assertEquals("the page's top is under the finger", travel / 2, M.at(M.progress(travel / 2)).page.t, 0.01f);
    }

    @Test public void releaseThresholds() {
        assertFalse(MiniMorph.completes(0.29f, 0));
        assertTrue(MiniMorph.completes(0.30f, 0));
        assertTrue(MiniMorph.completes(0.9f, 0));
        assertTrue("a fast fling down completes it from anywhere", MiniMorph.completes(0.05f, MiniMorph.FLING_PX_S));
        assertFalse("a slow drift springs back", MiniMorph.completes(0.1f, MiniMorph.FLING_PX_S - 1));
        assertFalse("a fling back up cancels it", MiniMorph.completes(0.8f, -MiniMorph.FLING_PX_S));
    }

    @Test public void reverseSymmetry() {
        for (float p = 0f; p <= 1f; p += 0.1f) {
            assertEquals("the curve is symmetric", 1f - MiniMorph.eased(p), MiniMorph.eased(1f - p), 0.0001f);
            // A maximize run at time t shows the frame a minimize run shows at 1 - t.
            float down = MiniMorph.eased(p), up = 1f - MiniMorph.eased(1f - p);
            assertTrue(M.at(down).cover.near(M.at(up).cover, 0.01f));
            assertTrue(M.at(down).page.near(M.at(up).page, 0.01f));
        }
        assertEquals("equal distances, equal times", MiniMorph.duration(0f, 1f, 1f), MiniMorph.duration(1f, 0f, 1f));
    }

    @Test public void durationsFollowTheAnimatorScale() {
        assertEquals(MiniMorph.FULL_MS, MiniMorph.duration(0f, 1f, 1f));
        assertEquals("an instant switch at scale 0", 0, MiniMorph.duration(0f, 1f, 0f));
        assertEquals(MiniMorph.FULL_MS * 2, MiniMorph.duration(0f, 1f, 2f));
        assertEquals("a short spring back still animates", MiniMorph.MIN_MS, MiniMorph.duration(0.1f, 0f, 1f));
        assertEquals(0, MiniMorph.duration(1f, 1f, 1f));
    }

    /** The activity runs it: swipe down into the bar, a tap on the bar back out, logged, at the animator scale. */
    @Test public void theActivityWiresIt() throws Exception {
        String src = new String(Files.readAllBytes(Paths.get("src/main/java/dev/daylightstation/daylight/cap/mediaservice/shell/NowPlayingActivity.java")), StandardCharsets.UTF_8);
        assertTrue(src.contains("MiniMorph.completes(morphP, vy)"));
        assertTrue(src.contains("runMorph(0f, \"maximize\", at)"));
        assertTrue(src.contains("note(\"np.transition\", \"direction\", direction, \"ms\""));
        assertTrue(src.contains("Settings.Global.ANIMATOR_DURATION_SCALE"));
        assertTrue("a collapsed page closes without the fall", src.contains("if (morphedOut) overridePendingTransition(0, 0);"));
    }
}
