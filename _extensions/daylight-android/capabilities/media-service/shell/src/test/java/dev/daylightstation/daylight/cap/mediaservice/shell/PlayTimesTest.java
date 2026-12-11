package dev.daylightstation.daylight.cap.mediaservice.shell;

import static org.junit.Assert.*;

import org.junit.Test;

public class PlayTimesTest {
    private static final long S = 1000, M = 60 * S;

    /** Elapsed is media time; what is left is the media time left spent at the rate it plays at. */
    @Test public void elapsedIsMediaTimeAndLeftIsSpentAtTheRate() {
        PlayTimes t = PlayTimes.of(22 * M + 41 * S, 24 * M + 31 * S, 2f);
        assertEquals("22:41", t.elapsed);
        assertEquals("0:55", t.left);
        assertEquals("2×", t.rate);
        assertEquals("left at 2×", t.leftUnit());
        assertEquals("22:41 elapsed, 0:55 left at 2×", t.spoken());
    }

    @Test public void atNormalSpeedTheLeftIsTheMediaLeft() {
        PlayTimes t = PlayTimes.of(16 * M + 26 * S, 16 * M + 50 * S, 1f);
        assertEquals("0:24", t.left);
        assertEquals("left at 1×", t.leftUnit());
    }

    /** A target that has not said its rate: no estimate is made up. */
    @Test public void anUnknownRateSaysSo() {
        PlayTimes t = PlayTimes.of(5 * M, 10 * M, -1f);
        assertEquals("5:00", t.elapsed);
        assertEquals("", t.left);
        assertEquals(PlayTimes.UNCONFIRMED, t.leftUnit());
    }

    @Test public void anUnknownLengthHasOnlyTheElapsed() {
        PlayTimes t = PlayTimes.of(5 * M, 0, 1f);
        assertEquals("5:00", t.elapsed);
        assertEquals("", t.left);
        assertEquals("", t.leftUnit());
    }
}
