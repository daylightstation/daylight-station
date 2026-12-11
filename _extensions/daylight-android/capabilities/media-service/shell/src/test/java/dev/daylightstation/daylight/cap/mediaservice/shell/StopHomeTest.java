package dev.daylightstation.daylight.cap.mediaservice.shell;

import static org.junit.Assert.*;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Paths;

import org.junit.Test;

/** The owner's stop/home hierarchy: one command for Stop and go home and the D-pad's Home; ⋮ holds item things only. */
public class StopHomeTest {
    private static String np() throws Exception {
        return new String(Files.readAllBytes(Paths.get("src/main/java/dev/daylightstation/daylight/cap/mediaservice/shell/NowPlayingActivity.java")),
                StandardCharsets.UTF_8);
    }

    private static String body(String src, String signature) {
        int at = src.indexOf(signature);
        assertTrue("missing: " + signature, at >= 0);
        int end = src.indexOf("\n    private ", at + signature.length());
        return src.substring(at, end < 0 ? src.length() : end);
    }

    /** The pill, the device sheet's first row and the pad's Home all go through goHome, which sends the Home input. */
    @Test public void stopAndHomeSendTheIdenticalCommand() throws Exception {
        String src = np();
        assertEquals("home", NowPlayingFrame.HOME_INPUT);
        assertTrue(body(src, "private void goHome(").contains("press(NowPlayingFrame.HOME_INPUT, null)"));
        assertTrue("the pad's Home", body(src, "private View homePadKey()").contains("goHome(v, \"pad\")"));
        assertTrue("the paused pill", src.contains("stopHome.setOnClickListener(v -> goHome(v, \"paused-pill\"))"));
        assertTrue("the device sheet", body(src, "private void openDeviceSheet()").contains("goHome(null, \"device-sheet\")"));
        assertFalse("no other Home press", src.contains("press(\"home\""));
        assertTrue("ui.tap control=stop-home", src.contains("UiTelemetry.tag(stopHome, \"stop-home\")"));
    }

    @Test public void moreHasNoStopRow() throws Exception {
        String more = body(np(), "private void openMore()");
        assertFalse(more.contains("daylight_ic_stop"));
        assertFalse(more.contains("\"Stop"));
        assertFalse("power is the device sheet's", more.contains("powerRow"));
    }

    @Test public void theHeaderChipOpensTheDeviceSheet() throws Exception {
        assertTrue(np().contains("viewChip.root.setOnClickListener(v -> openDeviceSheet())"));
    }

    @Test public void theToggleIsNeverThePlayMark() throws Exception {
        assertFalse(body(np(), "private void paintPadToggle()").contains("daylight_np_play"));
    }
}
