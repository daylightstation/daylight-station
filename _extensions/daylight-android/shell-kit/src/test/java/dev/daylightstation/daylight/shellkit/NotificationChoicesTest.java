package dev.daylightstation.daylight.shellkit;

import static org.junit.Assert.*;

import org.junit.Test;

public class NotificationChoicesTest {
    @Test public void householdAndAppCategoriesCanBeSwitched() {
        for (String id : new String[] { "daylight_general", "daylight_uploads", "daylight_downloads", "daylight-car",
                "push-household-alerts-alert", "push-household-alerts-low", "push-general-low", "daylight_push_link_2" }) {
            assertTrue(id, NotificationChoices.switchable(id));
        }
    }

    @Test public void noticesARunningServiceMustShowHaveNoSwitch() {
        for (String id : new String[] { "daylight_recording", "default_channel_id", "daylight_play_start", "daylight_service", "daylight_downloads_running" }) {
            assertFalse(id, NotificationChoices.switchable(id));
        }
    }

    @Test public void noCategoryIsNotSwitchable() {
        assertFalse(NotificationChoices.switchable(null));
        assertFalse(NotificationChoices.switchable(""));
    }

    @Test public void withoutAContextEverythingIsAllowed() {
        assertTrue(NotificationChoices.allows(null, "daylight_general"));
    }
}
