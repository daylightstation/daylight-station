package net.kckern.daylight.cap.location.shell;

import static org.junit.Assert.*;

import org.json.JSONObject;
import org.junit.Test;

import java.util.Arrays;

public class LocationPermissionCheckTest {
    @Test public void stepsAreAskedInAndroidsOrderFineBeforeBackground() throws Exception {
        JSONObject none = new JSONObject();
        assertEquals(Arrays.asList("fine", "background", "activity", "notifications", "batteryExempt", "locationOn"),
                LocationPermissionCheck.missing(none));
        JSONObject some = new JSONObject().put("fine", true).put("activity", true).put("notifications", true).put("locationOn", true);
        assertEquals(Arrays.asList("background", "batteryExempt"), LocationPermissionCheck.missing(some));
        assertFalse(LocationPermissionCheck.canRecord(some));
        some.put("background", true);
        assertTrue("battery is asked for, but the trail records without it", LocationPermissionCheck.canRecord(some));
        assertEquals("Allow all the time", LocationPermissionCheck.words("background"));
    }
}
