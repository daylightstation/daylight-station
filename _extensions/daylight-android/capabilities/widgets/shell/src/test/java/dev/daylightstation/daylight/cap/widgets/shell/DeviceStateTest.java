package dev.daylightstation.daylight.cap.widgets.shell;

import static org.junit.Assert.assertEquals;

import org.json.JSONObject;
import org.junit.Test;

public class DeviceStateTest {
    private static JSONObject snap(String state, boolean item) throws Exception {
        JSONObject s = new JSONObject().put("state", state);
        if (item) s.put("currentItem", new JSONObject().put("title", "Flows"));
        return s;
    }

    @Test public void aLoadedItemIsPlayingOrPaused() throws Exception {
        assertEquals(DeviceState.PLAYING, DeviceState.of(200, snap("playing", true), false));
        assertEquals(DeviceState.PAUSED, DeviceState.of(200, snap("paused", true), true));
    }

    @Test public void answeringWithNothingLoadedIsReady() throws Exception {
        assertEquals(DeviceState.READY, DeviceState.of(204, null, null));
        assertEquals(DeviceState.READY, DeviceState.of(200, snap("idle", false), false));
    }

    @Test public void notAnsweringIsAsleepWhenHomeCanWakeItElseOff() {
        assertEquals(DeviceState.ASLEEP, DeviceState.of(503, null, true));
        assertEquals(DeviceState.OFF, DeviceState.of(503, null, false));
        assertEquals(DeviceState.OFF, DeviceState.of(404, null, false));
        assertEquals("wake path not known", DeviceState.UNKNOWN, DeviceState.of(503, null, null));
        assertEquals("no answer", DeviceState.UNKNOWN, DeviceState.of(0, null, true));
    }

    @Test public void offGoesLastAndDimmed() {
        assertEquals(2, DeviceState.OFF.rank());
        assertEquals(0, DeviceState.ASLEEP.rank());
        assertEquals("Asleep", DeviceState.ASLEEP.word());
        assertEquals(true, DeviceState.OFF.dimmed());
    }
}
