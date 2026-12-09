package dev.daylightstation.daylight.cap.webviewhost;

import static org.junit.Assert.*;

import org.junit.Test;

public class IdleCloseTest {
    @Test public void closesOnlyAfterTheQuietTimeWithNoSound() {
        assertFalse("0 never closes: every kiosk's default", IdleClose.due(1_000_000, 0, 0, false));
        assertFalse(IdleClose.due(100_000, 41_000, 60, false));
        assertTrue(IdleClose.due(101_000, 41_000, 60, false));
        assertFalse("a cast still playing keeps the window", IdleClose.due(1_000_000, 0, 60, true));
    }
}
