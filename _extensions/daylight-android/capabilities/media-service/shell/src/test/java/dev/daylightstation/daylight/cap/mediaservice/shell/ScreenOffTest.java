package dev.daylightstation.daylight.cap.mediaservice.shell;

import static org.junit.Assert.*;

import org.junit.Test;

/** A screen that reports off: Resume on this phone and Choose device in place of the transport (the approved frame). */
public class ScreenOffTest {
    static ScreenOff.Place lecture(float rate) {
        return new ScreenOff.Place("office-tv", "plex:900", "Episode 11", "https://art/900.jpg", true, true, "", 986_000);
    }

    @Test public void anOffScreenWithWhatWasOnItShowsTheTwoActions() {
        assertTrue(ScreenOff.showsActions(true, "OFF", lecture(2f), "office-tv"));
        assertTrue(ScreenOff.showsActions(true, "NOT_ON", lecture(2f), "office-tv"));
    }

    @Test public void notOffNotARemoteOrNothingKnownShowsNone() {
        assertFalse(ScreenOff.showsActions(true, "ON", lecture(2f), "office-tv"));
        assertFalse(ScreenOff.showsActions(true, "IDLE", lecture(2f), "office-tv"));
        assertFalse(ScreenOff.showsActions(true, "", lecture(2f), "office-tv"));
        assertFalse(ScreenOff.showsActions(false, "OFF", lecture(2f), "office-tv"));
        assertFalse(ScreenOff.showsActions(true, "OFF", null, "office-tv"));
        // What was on another screen is not this one's.
        assertFalse(ScreenOff.showsActions(true, "OFF", lecture(2f), "kitchen-tv"));
    }

    @Test public void theWordsNameTheScreen() {
        assertEquals("Resume on this phone", ScreenOff.RESUME);
        assertEquals("Choose device", ScreenOff.CHOOSE);
        assertEquals("Office Screen is off", ScreenOff.line("Office Screen"));
    }

    /** The place, never the screen's rate: the course's remembered rate applies here (ContextSpeedTest). */
    @Test public void resumingHerePlaysTheItemAtTheScreensPlace() {
        ScreenOff.Place p = lecture(2f);
        assertEquals("p:plex:900", p.playId());
        assertEquals(986_000, p.positionMs);
    }

    @Test public void aTextItemResumesUnderItsCanonicalLeaf() {
        ScreenOff.Place talk = new ScreenOff.Place("office-tv", "plex:77", "A talk", "", false, true, "talk", 1000);
        assertEquals("p:" + TextIds.leafCanonical("plex:77"), talk.playId());
    }
}
