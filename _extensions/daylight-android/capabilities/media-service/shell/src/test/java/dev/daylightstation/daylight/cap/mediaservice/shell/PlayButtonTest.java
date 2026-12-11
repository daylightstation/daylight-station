package dev.daylightstation.daylight.cap.mediaservice.shell;

import static org.junit.Assert.*;

import org.junit.Test;

import java.util.Arrays;

public class PlayButtonTest {
    private static final String DOT = " · ";
    private static final PlayButton.Candidate NONE = PlayButton.Candidate.none();

    private static PlayButton.Candidate screen(String id, String name, PlayButton.Reach reach) { return new PlayButton.Candidate(id, name, reach); }

    private static final PlayButton.Candidate OFFICE = screen("office-tv", "Office Screen", PlayButton.Reach.ON);
    private static final PlayButton.Candidate OFFICE_OFF = screen("office-tv", "Office Screen", PlayButton.Reach.OFF);
    private static final PlayButton.Candidate LIVING = screen("livingroom-tv", "Living Room TV", PlayButton.Reach.UNKNOWN);
    private static final PlayButton.Candidate PHONE = new PlayButton.Candidate(PlayButton.PHONE, "This phone", PlayButton.Reach.ON);

    // ── where it plays ──

    @Test public void noSessionAndNothingRememberedIsThisPhone() {
        PlayButton.Target t = PlayButton.resolve(NONE, NONE, NONE, NONE);
        assertTrue(t.phone());
        assertEquals("This phone", t.name);
        assertEquals("", t.notice);
    }

    @Test public void aSessionOnAScreenIsThatScreen() {
        PlayButton.Target t = PlayButton.resolve(NONE, NONE, OFFICE, LIVING);
        assertEquals("office-tv", t.id);
        assertEquals("Office Screen", t.name);
        assertEquals("", t.notice);
    }

    @Test public void aScreenNotKnownEitherWayIsStillTheTarget() {
        assertEquals("livingroom-tv", PlayButton.resolve(NONE, NONE, screen("livingroom-tv", "Living Room TV", PlayButton.Reach.UNKNOWN), NONE).id);
    }

    @Test public void theControlledScreenOffIsThisPhoneWithTheNotice() {
        PlayButton.Target t = PlayButton.resolve(NONE, NONE, OFFICE_OFF, NONE);
        assertTrue(t.phone());
        assertEquals("Office Screen is off", t.notice);
    }

    @Test public void aScopedBrowseKeepsItsTargetWhateverElseIsKnown() {
        PlayButton.Target t = PlayButton.resolve(screen("kitchen", "Kitchen", PlayButton.Reach.UNKNOWN), PHONE, OFFICE, LIVING);
        assertEquals("kitchen", t.id);
        assertEquals("", t.notice);
    }

    @Test public void withNoSessionTheLastPickIsRememberedIfItIsNotOff() {
        assertEquals("livingroom-tv", PlayButton.resolve(NONE, NONE, NONE, LIVING).id);
        PlayButton.Target off = PlayButton.resolve(NONE, NONE, NONE, OFFICE_OFF);
        assertTrue("the remembered screen is off: this phone", off.phone());
        assertEquals("Office Screen is off", off.notice);
        assertTrue("This phone remembered", PlayButton.resolve(NONE, NONE, NONE, PHONE).phone());
    }

    @Test public void theControlledScreenComesBeforeTheRememberedPick() {
        assertEquals("office-tv", PlayButton.resolve(NONE, NONE, OFFICE, LIVING).id);
        assertEquals("controlled one off: the remembered one", "livingroom-tv", PlayButton.resolve(NONE, NONE, OFFICE_OFF, LIVING).id);
        assertEquals("and it still says why", "Office Screen is off", PlayButton.resolve(NONE, NONE, OFFICE_OFF, LIVING).notice);
    }

    @Test public void aPickOnThisPageWinsOverTheSessionEvenThisPhone() {
        assertTrue(PlayButton.resolve(NONE, PHONE, OFFICE, LIVING).phone());
        assertEquals("livingroom-tv", PlayButton.resolve(NONE, LIVING, OFFICE, NONE).id);
    }

    @Test public void offAtTheTapSaysItAndPlaysHere() {
        assertEquals("Office Screen is off" + DOT + "playing here", PlayButton.offAtTap("Office Screen", false));
        assertEquals("Office Screen can't be reached" + DOT + "playing here", PlayButton.offAtTap("Office Screen", true));
    }

    // ── the chip ──

    @Test public void theChipAlwaysNamesWhereItPlaysEvenThisPhone() {
        assertEquals(Arrays.asList("This phone", "Phone", ""), Arrays.asList(PlayButton.chipNames(PlayButton.resolve(NONE, NONE, NONE, NONE))));
        assertEquals(Arrays.asList("Office", ""), Arrays.asList(PlayButton.chipNames(PlayButton.resolve(NONE, NONE, OFFICE, NONE))));
        assertEquals("Living Room", PlayButton.shortName("Living Room TV"));
        assertEquals("Screen", PlayButton.shortName("Screen"));
        assertEquals("Kitchen", PlayButton.shortName("Kitchen"));
    }

    /** devices.yml short_name wins ("Piano" for "Piano Tablet"); without one the chip guesses from the name. */
    @Test public void theChipPrefersTheConfiguredShortNameAndElseGuesses() {
        PlayButton.Candidate piano = new PlayButton.Candidate("yellow-room-tablet", "Piano Tablet", "Piano", PlayButton.Reach.ON);
        for (PlayButton.Target t : new PlayButton.Target[] {
                PlayButton.resolve(piano, NONE, NONE, NONE),
                PlayButton.resolve(NONE, piano, NONE, NONE),
                PlayButton.resolve(NONE, NONE, piano, NONE),
                PlayButton.resolve(NONE, NONE, NONE, piano) }) {
            assertEquals("Piano", t.shortName);
            assertEquals(Arrays.asList("Piano", ""), Arrays.asList(PlayButton.chipNames(t)));
            // TalkBack still reads the whole name.
            assertEquals("Playing on Piano Tablet. Change device", PlayButton.chipSpoken(t));
        }
        PlayButton.Candidate blank = new PlayButton.Candidate("office-tv", "Office Screen", " ", PlayButton.Reach.ON);
        assertEquals(Arrays.asList("Office", ""), Arrays.asList(PlayButton.chipNames(PlayButton.resolve(NONE, blank, NONE, NONE))));
        assertEquals("Piano", PlayButton.shortName("Piano Tablet", "Piano"));
        assertEquals("Office", PlayButton.shortName("Office Screen", ""));
        assertEquals("Office", PlayButton.shortName("Office Screen", null));
    }

    @Test public void theChipNeverGoesUnderATouchTarget() {
        assertTrue(PlayButton.chipFixed(1f, false) >= PlayButton.CHIP_MIN_DP);
    }

    // ── TalkBack ──

    @Test public void talkBackReadsTheWholeSentenceAndWhereItPlays() {
        ItemPage.SeasonButton b = ItemPage.seasonPrimary(Arrays.asList(new ItemPage.Episode(12, 1925, 1617, false, "2026-12-11 07:29:22")), 2f);
        PlayButton.Target office = PlayButton.resolve(NONE, NONE, OFFICE, NONE);
        assertEquals("Resume episode 12, 5 minutes left, at 2 times, on Office Screen", PlayButton.actionSpoken(b, office));
        assertEquals("Playing on Office Screen. Change device", PlayButton.chipSpoken(office));
        PlayButton.Target phone = PlayButton.resolve(NONE, NONE, NONE, NONE);
        assertEquals("Resume episode 12, 5 minutes left, at 2 times, on this phone", PlayButton.actionSpoken(b, phone));
        assertEquals("Playing on this phone. Change device", PlayButton.chipSpoken(phone));
    }

    // ── one line, whatever the width ──

    /** 8 dp a character for the action, 6 for the detail, 7 for the chip's name, 1 px a dp. */
    private static final PlayButton.Measure M = new PlayButton.Measure() {
        @Override public float head(String s) { return 8 * s.length(); }
        @Override public float detail(String s) { return 6 * s.length(); }
        @Override public float chip(String s) { return 7 * s.length(); }
    };

    private static ItemPage.Words resume12() {
        return ItemPage.seasonPrimary(Arrays.asList(new ItemPage.Episode(12, 1925, 1617, false, "2026-12-11 07:29:22")), 2f);
    }

    private static ItemPage.Words resume() { return ItemPage.primary(false, false, 1617, 1925, 2f, "Ep"); }

    private static String[] phone() { return PlayButton.chipNames(PlayButton.resolve(NONE, NONE, NONE, NONE)); }

    private static String[] office() { return PlayButton.chipNames(PlayButton.resolve(NONE, NONE, OFFICE, NONE)); }

    private static void fits(String detail, String chip, PlayButton.Fit f) {
        assertEquals(detail, f.detail);
        assertEquals(chip, f.chip);
    }

    @Test public void withRoomEverythingShows() {
        fits("5 min left" + DOT + "2×", "This phone", PlayButton.fit(resume12(), phone(), 420, 1f, M));
    }

    @Test public void leftGoesFirstThenTheTimeTheSpeedStays() {
        fits("5 min" + DOT + "2×", "This phone", PlayButton.fit(resume12(), phone(), 390, 1f, M));
        fits("2×", "This phone", PlayButton.fit(resume12(), phone(), 360, 1f, M));
    }

    @Test public void thenTheChipShortensThenIsItsIconAlone() {
        fits("2×", "Phone", PlayButton.fit(resume12(), phone(), 310, 1f, M));
        fits("at 280 dp", "2×", "", PlayButton.fit(resume12(), phone(), 280, 1f, M));
        fits("at 220 dp: as little as it gets, the speed still there", "2×", "", PlayButton.fit(resume12(), phone(), 220, 1f, M));
    }

    private static void fits(String why, String detail, String chip, PlayButton.Fit f) {
        assertEquals(why, detail, f.detail);
        assertEquals(why, chip, f.chip);
    }

    @Test public void theEpisodePagesShortActionKeepsMoreAt280And220() {
        fits("2×", "This phone", PlayButton.fit(resume(), phone(), 280, 1f, M));
        fits("2×", "Phone", PlayButton.fit(resume(), phone(), 220, 1f, M));
        fits("a screen", "5 min" + DOT + "2×", "Office", PlayButton.fit(resume(), office(), 280, 1f, M));
        fits("a screen at 220", "2×", "", PlayButton.fit(resume(), office(), 220, 1f, M));
    }

    @Test public void atOneTimesThereIsNoSpeedToKeep() {
        ItemPage.Words w = ItemPage.primary(false, false, 0, 1925, 1f, "Ep");
        fits("32 min", "This phone", PlayButton.fit(w, phone(), 420, 1f, M));
        fits("", "", PlayButton.fit(w, phone(), 150, 1f, M));
    }

    @Test public void openPlayerHasNoChip() {
        ItemPage.Words w = ItemPage.primary(true, false, 860, 1925, 2f, "Ep");
        PlayButton.Fit f = PlayButton.fit(w, null, 300, 1f, M);
        assertEquals("", f.detail);
        assertNull(f.chip);
    }
}
