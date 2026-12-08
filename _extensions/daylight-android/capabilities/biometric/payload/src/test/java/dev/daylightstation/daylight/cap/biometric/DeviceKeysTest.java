package dev.daylightstation.daylight.cap.biometric;

import static org.junit.Assert.*;

import dev.daylightstation.daylight.core.CoreRuntime;
import dev.daylightstation.daylight.core.spi.DeviceKeys;
import dev.daylightstation.daylight.core.testing.TestCore;

import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Rule;
import org.junit.Test;
import org.junit.rules.TemporaryFolder;

/** The keys as the This device page reads them (notifications, GET /privacy). */
public class DeviceKeysTest {
    @Rule public TemporaryFolder tmp = new TemporaryFolder();

    @Test public void eachEnrolledKeyWithItsPurposeIdAndStatus() throws Exception {
        CoreRuntime core = TestCore.create(tmp.newFolder());
        KeyState state = new KeyState(new java.io.File(tmp.newFolder(), "device-trust.json"));
        core.add(new BiometricCapability(null, null, null, null, state));
        core.prepare(new JSONObject());
        DeviceKeys keys = core.services().find(DeviceKeys.class);
        assertNotNull(keys);
        assertEquals("nothing enrolled yet", 0, keys.keys().length());

        state.put(KeyState.DEVICE, "k-dev", "active", null);
        state.put(KeyState.BIOMETRIC, "k-bio", "refused", "no_owner");
        JSONArray listed = keys.keys();
        assertEquals(2, listed.length());
        assertEquals("device", listed.getJSONObject(0).getString("purpose"));
        assertEquals("k-dev", listed.getJSONObject(0).getString("keyId"));
        assertEquals("active", listed.getJSONObject(0).getString("status"));
        assertEquals("biometric", listed.getJSONObject(1).getString("purpose"));
        assertEquals("refused", listed.getJSONObject(1).getString("status"));
    }
}
