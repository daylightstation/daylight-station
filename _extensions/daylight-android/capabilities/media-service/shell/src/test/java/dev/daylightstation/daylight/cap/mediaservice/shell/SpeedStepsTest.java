package dev.daylightstation.daylight.cap.mediaservice.shell;

import static org.junit.Assert.*;

import org.junit.Test;

public class SpeedStepsTest {
    @Test public void theSliderRunsFromHalfToThreeInTwentiethSteps() {
        assertEquals(50, SpeedSteps.MAX_INDEX);
        assertEquals(0.5f, SpeedSteps.at(0), 1e-4);
        assertEquals(3f, SpeedSteps.at(50), 1e-4);
        assertEquals(1.5f, SpeedSteps.at(SpeedSteps.index(1.5f)), 1e-4);
        assertEquals(1.05f, SpeedSteps.at(11), 1e-4);
        assertEquals(3f, SpeedSteps.at(99), 1e-4);
    }

    @Test public void minusAndPlusMoveATenthAndStopAtTheEnds() {
        assertEquals(1.6f, SpeedSteps.nudge(1.5f, 1), 1e-4);
        assertEquals(1.4f, SpeedSteps.nudge(1.5f, -1), 1e-4);
        assertEquals(3f, SpeedSteps.nudge(2.95f, 1), 1e-4);
        assertEquals(0.5f, SpeedSteps.nudge(0.55f, -1), 1e-4);
    }

    @Test public void aTickAtEachQuarter() {
        assertTrue(SpeedSteps.crossesQuarter(1.2f, 1.25f));
        assertTrue(SpeedSteps.crossesQuarter(1.2f, 1.3f));
        assertFalse(SpeedSteps.crossesQuarter(1.3f, 1.35f));
        assertTrue(SpeedSteps.crossesQuarter(1.3f, 1.25f));
        assertFalse(SpeedSteps.crossesQuarter(1.25f, 1.3f));   // leaving a quarter is not landing on one
        assertFalse(SpeedSteps.crossesQuarter(1.5f, 1.5f));
    }

    @Test public void presetsAreOneToTwoWithNormalUnderOne() {
        assertEquals(0, SpeedSteps.preset(1f));
        assertEquals(2, SpeedSteps.preset(1.5f));
        assertEquals(-1, SpeedSteps.preset(1.1f));
        assertEquals("1×", SpeedSteps.presetLabel(0));
        assertEquals("Normal", SpeedSteps.presetNote(0));
        assertEquals("1.75×", SpeedSteps.presetLabel(3));
        assertEquals("", SpeedSteps.presetNote(3));
        assertEquals("For this book · remembered", SpeedSteps.footnote(SpeedSteps.Scope.BOOK));
        assertEquals("For this video · remembered", SpeedSteps.footnote(SpeedSteps.Scope.VIDEO));
        assertEquals("", SpeedSteps.footnote(SpeedSteps.Scope.NONE));
    }

    // The picker's two lines (the approved frame, 2026-12-10).

    @Test public void thePickerSaysTheRateActuallyPlaying() {
        assertEquals("Playing at 2×", SpeedSteps.playingAt(2f));
        assertEquals("Playing at 1.25×", SpeedSteps.playingAt(1.25f));
        assertEquals("Playback speed unconfirmed", SpeedSteps.playingAt(-1f));
    }

    @Test public void thePickerSaysWhatHomeRemembersForTheCourse() {
        assertEquals("Remembered for this course: 2×",
                SpeedSteps.rememberedLine(new ContextSpeed.Answer(2f, "remembered", "plex:7", "lecture"), true, dev.daylightstation.daylight.shellkit.Lexicon.of(dev.daylightstation.daylight.shellkit.Lexicon.Kind.COURSE)));
        assertEquals("No speed remembered",
                SpeedSteps.rememberedLine(new ContextSpeed.Answer(1f, "class", "", "lecture"), true, dev.daylightstation.daylight.shellkit.Lexicon.of(dev.daylightstation.daylight.shellkit.Lexicon.Kind.COURSE)));
        assertEquals("No speed remembered",
                SpeedSteps.rememberedLine(new ContextSpeed.Answer(1.5f, "rememberedDefault", "", "lecture"), true, dev.daylightstation.daylight.shellkit.Lexicon.of(dev.daylightstation.daylight.shellkit.Lexicon.Kind.COURSE)));
        assertEquals("Remembered for this poem collection: 2×", SpeedSteps.rememberedLine(
                new ContextSpeed.Answer(2f, "remembered", "readalong:poetry/remedy/70", "poem"), true, dev.daylightstation.daylight.shellkit.Lexicon.of(dev.daylightstation.daylight.shellkit.Lexicon.Kind.POEMS)));
        assertEquals("No speed remembered", SpeedSteps.rememberedLine(null, true, dev.daylightstation.daylight.shellkit.Lexicon.of(dev.daylightstation.daylight.shellkit.Lexicon.Kind.COURSE)));
        // Still asking home: nothing is claimed yet.
        assertEquals("", SpeedSteps.rememberedLine(null, false, dev.daylightstation.daylight.shellkit.Lexicon.of(dev.daylightstation.daylight.shellkit.Lexicon.Kind.COURSE)));
    }
}
