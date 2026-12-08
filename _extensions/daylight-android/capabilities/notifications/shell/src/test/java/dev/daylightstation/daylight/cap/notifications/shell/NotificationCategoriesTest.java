package dev.daylightstation.daylight.cap.notifications.shell;

import static org.junit.Assert.assertEquals;

import org.junit.Test;

public class NotificationCategoriesTest {
    @Test public void importanceReadsAsALevel() {
        assertEquals("Off", NotificationCategories.level(0));
        assertEquals("Silent", NotificationCategories.level(1));
        assertEquals("Silent", NotificationCategories.level(2));
        assertEquals("Sound", NotificationCategories.level(3));
        assertEquals("Urgent", NotificationCategories.level(4));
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
