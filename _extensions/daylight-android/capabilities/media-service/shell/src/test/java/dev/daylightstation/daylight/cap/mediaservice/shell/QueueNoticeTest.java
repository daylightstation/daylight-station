package dev.daylightstation.daylight.cap.mediaservice.shell;

import static org.junit.Assert.*;

import org.junit.Test;

/** The queue snackbar on Now playing: Undo only for a tap, and only when something was lost. */
public class QueueNoticeTest {
    @Test public void aMoveOfTheTouchSlopOrMoreIsASwipe() {
        assertFalse(QueueSnackbar.swiped(100, 100, 100, 100, 24));
        assertFalse(QueueSnackbar.swiped(100, 100, 123, 90, 24));
        assertTrue(QueueSnackbar.swiped(100, 100, 124, 100, 24));
        assertTrue("a swipe up from the transport", QueueSnackbar.swiped(100, 300, 100, 120, 24));
    }

    @Test public void replacingTheItemHandedToAScreenLosesNothing() {
        Object handed = new Object();
        assertTrue(QueueVerbs.replacesHandedOff(handed, handed, false));
        assertFalse("it plays here again", QueueVerbs.replacesHandedOff(handed, handed, true));
        assertFalse("another item", QueueVerbs.replacesHandedOff(new Object(), handed, false));
        assertFalse(QueueVerbs.replacesHandedOff(null, null, false));
    }
}
