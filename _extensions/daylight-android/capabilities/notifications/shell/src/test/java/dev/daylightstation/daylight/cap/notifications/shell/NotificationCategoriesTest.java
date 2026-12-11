package dev.daylightstation.daylight.cap.notifications.shell;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import dev.daylightstation.daylight.shellkit.NotificationChoices;

import org.junit.Test;

public class NotificationCategoriesTest {
    /** Each word says what the person sees and hears, never a loudness name that reads as "hidden". */
    @Test public void importanceReadsAsWhatThePersonSees() {
        assertEquals("Off", NotificationCategories.level(0));
        assertEquals("Off", NotificationCategories.level(-1000));
        assertEquals("In the list only", NotificationCategories.level(1));
        assertEquals("Shown, no sound", NotificationCategories.level(2));
        assertEquals("Shown with sound", NotificationCategories.level(3));
        assertEquals("Pops up with sound", NotificationCategories.level(4));
        assertEquals("Pops up with sound", NotificationCategories.level(5));
    }

    @Test public void theOldLoudnessWordsAreGone() {
        for (int i = -1; i <= 5; i++) {
            String w = NotificationCategories.level(i);
            assertFalse(w, w.equals("Silent") || w.equals("Sound") || w.equals("Urgent"));
        }
    }

    @Test public void aSwitchedCategoryReadsItsLevelWhenOnAndOffWhenOff() {
        assertEquals("Shown, no sound", NotificationCategories.state("daylight_uploads", 2, false, true));
        assertEquals("Pops up with sound", NotificationCategories.state("push-general-alert", 4, false, true));
        assertEquals("Off", NotificationCategories.state("push-general-alert", 4, false, false));
    }

    @Test public void androidBlockingItReadsOffWhateverTheAppSwitchSays() {
        assertEquals("Off", NotificationCategories.state("push-general-low", 2, true, true));
        assertEquals("Off", NotificationCategories.state("push-general-low", 0, false, true));
        assertEquals("Off", NotificationCategories.state("daylight_recording", 2, true, true));
    }

    /** Android raises a foreground service's category to low: on, the card is there while the link runs. */
    @Test public void connectedToHomeSaysItIsShownWhileConnected() {
        assertEquals("Shown while connected", NotificationCategories.state("daylight_push_link_2", 1, false, true));
        assertEquals("Shown while connected", NotificationCategories.state("daylight_push_link_2", 2, false, true));
        assertEquals("Off", NotificationCategories.state("daylight_push_link_2", 2, false, false));
    }

    @Test public void aServicesOwnNoticeSaysWhenItShows() {
        assertEquals("Shown while recording", NotificationCategories.state("daylight_recording", 2, false, true));
        assertEquals("Shown while playing", NotificationCategories.state("default_channel_id", 2, false, true));
        assertEquals("Shown while a play starts", NotificationCategories.state("daylight_play_start", 2, false, true));
        assertEquals("Shown while running in the background", NotificationCategories.state("daylight_service", 1, false, true));
    }

    /** Downloads off stops the keep and undo notices; the running download's own card is Android's. */
    @Test public void downloadsOffSaysTheDownloadCardStays() {
        assertEquals("Off", NotificationCategories.state("daylight_downloads", 2, false, false));
        assertEquals("Shown while downloading", NotificationCategories.state("daylight_downloads_running", 2, false, true));
        assertEquals("Shown, no sound", NotificationCategories.state("daylight_downloads", 2, false, true));
    }

    @Test public void everyCategoryWithoutASwitchSaysWhenItShows() {
        for (String id : new String[] { "daylight_recording", "default_channel_id", "daylight_play_start", "daylight_service" }) {
            assertFalse(id, NotificationChoices.switchable(id));
            assertTrue(id, NotificationCategories.shownWhile(id).startsWith("Shown while "));
        }
        assertEquals("", NotificationCategories.shownWhile("push-general-low"));
        assertEquals("", NotificationCategories.shownWhile(null));
    }

    @Test public void householdIsThePushesAndTheCar() {
        assertTrue(NotificationCategories.household("push-general-low"));
        assertTrue(NotificationCategories.household("push-donow-approvals-alert"));
        assertTrue(NotificationCategories.household("daylight-car"));
        assertFalse(NotificationCategories.household("daylight_push_link_2"));
        assertFalse(NotificationCategories.household("daylight_general"));
        assertFalse(NotificationCategories.household("default_channel_id"));
        assertFalse(NotificationCategories.household(null));
    }

    @Test public void theAppsOwnGroupReadsAsNone() {
        assertEquals("", NotificationCategories.groupLabel("Daylight"));
        assertEquals("", NotificationCategories.groupLabel(null));
        assertEquals("Calendar", NotificationCategories.groupLabel("Calendar"));
    }

    @Test public void aCategoryWithoutDescriptionSaysWhatItIsFor() {
        assertEquals("Own words", NotificationCategories.purpose("x", " Own words "));
        assertEquals("What is playing, with its controls", NotificationCategories.purpose("default_channel_id", ""));
        assertEquals("Household pushes that ask for attention", NotificationCategories.purpose("push-calendar-alert", null));
        assertEquals("", NotificationCategories.purpose("something-else", ""));
    }
}
