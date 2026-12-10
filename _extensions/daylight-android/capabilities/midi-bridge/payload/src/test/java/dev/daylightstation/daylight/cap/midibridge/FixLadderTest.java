package dev.daylightstation.daylight.cap.midibridge;

import static org.junit.Assert.*;

import org.junit.Test;

import java.util.ArrayList;
import java.util.List;

public class FixLadderTest {
    /** A link whose echo comes back after the named rung, or never. */
    private static final class FakeLink implements FixLadder.Rungs, FixLadder.Listener {
        final String healsAt;
        final List<String> applied = new ArrayList<>();
        final List<String> log = new ArrayList<>();
        boolean healed;

        FakeLink(String healsAt) { this.healsAt = healsAt; }

        @Override public void apply(String rung) throws Exception {
            applied.add(rung);
            if (rung.equals(healsAt)) healed = true;
            if ("L2".equals(rung) && "throw".equals(healsAt)) throw new IllegalStateException("radio refused");
        }
        @Override public boolean verify() { return healed; }
        @Override public boolean stopped() { return false; }
        @Override public void attempt(String rung) { log.add("attempt " + rung); }
        @Override public void result(String rung, boolean fixed, long ms, String error) {
            log.add("result " + rung + " " + fixed + (error == null ? "" : " " + error));
        }
    }

    @Test public void stopsAtTheFirstRungAfterWhichTheEchoReturns() {
        FakeLink link = new FakeLink("L1");
        FixLadder.Result r = FixLadder.run(null, link, link, () -> 0L);
        assertTrue(r.fixed);
        assertEquals("L1", r.rung);
        assertEquals(java.util.Collections.singletonList("L1"), link.applied);
    }

    @Test public void reachesL3OnlyAfterL1AndL2Fail() {
        FakeLink link = new FakeLink("L3");
        FixLadder.Result r = FixLadder.run(null, link, link, () -> 0L);
        assertTrue(r.fixed);
        assertEquals("L3", r.rung);
        assertEquals(java.util.Arrays.asList("L1", "L2", "L3"), link.applied);
        assertEquals(java.util.Arrays.asList("attempt L1", "result L1 false", "attempt L2", "result L2 false",
                "attempt L3", "result L3 true"), link.log);
    }

    @Test public void aRungThatThrowsIsAFailedRungAndTheLadderGoesOn() {
        FakeLink link = new FakeLink("throw");
        FixLadder.Result r = FixLadder.run(null, link, link, () -> 0L);
        assertFalse(r.fixed);
        assertEquals(3, r.attempts);
        assertTrue(link.log.contains("result L2 false radio refused"));
    }

    @Test public void startsFromTheRungAskedFor() {
        FakeLink link = new FakeLink("L3");
        FixLadder.run("L3", link, link, () -> 0L);
        assertEquals(java.util.Collections.singletonList("L3"), link.applied);
    }

    @Test(expected = IllegalArgumentException.class)
    public void anUnknownRungIsRefused() {
        FakeLink link = new FakeLink(null);
        FixLadder.run("L9", link, link, () -> 0L);
    }

    @Test public void stopsAtTheLastRungItWasGiven() {
        FakeLink link = new FakeLink("L3");
        FixLadder.Result r = FixLadder.run(null, "L2", link, link, () -> 0L);
        assertFalse(r.fixed);
        assertEquals(java.util.Arrays.asList("L1", "L2"), link.applied);
    }
}
