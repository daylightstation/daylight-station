package dev.daylightstation.daylight.cap.mediaservice.shell;

import static org.junit.Assert.*;

import org.junit.Test;

import java.util.Arrays;
import java.util.Collections;

public class PickerGroupsTest {
    @Test public void offScreensGoUnderOffButNeverTheOneInUse() {
        assertEquals(PickerGroups.Group.OFF, PickerGroups.of(ScreenSnapshot.Reach.OFF, false));
        assertEquals(PickerGroups.Group.OFF, PickerGroups.of(ScreenSnapshot.Reach.NOT_ON, false));
        assertEquals(PickerGroups.Group.IDLE, PickerGroups.of(ScreenSnapshot.Reach.OFF, true));
        assertEquals(PickerGroups.Group.PLAYING, PickerGroups.of(ScreenSnapshot.Reach.PLAYING_OR_PAUSED, false));
        assertEquals(PickerGroups.Group.IDLE, PickerGroups.of(ScreenSnapshot.Reach.IDLE, false));
        assertEquals(PickerGroups.Group.IDLE, PickerGroups.of(null, false));   // checking: stays in Available
    }

    @Test public void playingFirstThenIdleInTheOrderTheyAnswer() {
        PickerGroups.Group P = PickerGroups.Group.PLAYING, I = PickerGroups.Group.IDLE;
        assertEquals(0, PickerGroups.insertAt(Collections.emptyList(), P));
        assertEquals(1, PickerGroups.insertAt(Arrays.asList(P, I, I), P));
        assertEquals(3, PickerGroups.insertAt(Arrays.asList(P, I, I), I));
        assertEquals(0, PickerGroups.insertAt(Arrays.asList(I, I), P));
    }

    @Test public void theOffRowCountsThem() {
        assertEquals("Unavailable · 7", PickerGroups.offLabel(7));
        assertEquals(java.util.Arrays.asList("This phone", "Screens", "Speakers"), java.util.Arrays.asList(PickerGroups.THIS_PHONE, PickerGroups.SCREENS, PickerGroups.SPEAKERS));
        assertEquals("", PickerGroups.offLabel(0));
    }

    /** This phone, Screens, Speakers: a hub speaker is filed apart from the TVs and tablets. */
    @Test public void groupedThisPhoneScreensSpeakers() {
        assertEquals(PickerGroups.Section.PHONE, PickerGroups.section(TargetPicker.LOCAL, ""));
        assertEquals(PickerGroups.Section.SCREENS, PickerGroups.section("office-tv", "shield-tv"));
        assertEquals(PickerGroups.Section.SCREENS, PickerGroups.section("yellow-room-tablet", "android-tablet"));
        assertEquals(PickerGroups.Section.SCREENS, PickerGroups.section("portal", ""));
        assertEquals(PickerGroups.Section.SPEAKERS, PickerGroups.section("speaker-blue", "speaker"));
        assertEquals(Arrays.asList(PickerGroups.Section.PHONE, PickerGroups.Section.SCREENS, PickerGroups.Section.SPEAKERS),
                Arrays.asList(PickerGroups.Section.values()));
        assertEquals("Speakers", PickerGroups.heading(PickerGroups.Section.SPEAKERS));
    }

    /** This phone's row says what it is doing, as a screen's does. */
    @Test public void thisPhonesRowSaysWhatPlays() {
        assertEquals("Nothing playing", PickerGroups.phoneLine("", false));
        assertEquals("Fostering Integration", PickerGroups.phoneLine("Fostering Integration", true));
        assertEquals("Fostering Integration \u00b7 paused", PickerGroups.phoneLine("Fostering Integration", false));
    }
}
