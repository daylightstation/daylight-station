package dev.daylightstation.daylight.cap.deviceowner;

import static org.junit.Assert.*;

import dev.daylightstation.daylight.api.DeviceOwner;
import dev.daylightstation.daylight.core.CoreRuntime;
import dev.daylightstation.daylight.core.UnsupportedException;
import dev.daylightstation.daylight.core.spi.DeviceAdminAccess;
import dev.daylightstation.daylight.core.testing.TestCore;

import org.json.JSONObject;
import org.junit.After;
import org.junit.Before;
import org.junit.Rule;
import org.junit.Test;
import org.junit.rules.TemporaryFolder;

import java.util.ArrayList;
import java.util.List;

public class DeviceOwnerCapabilityTest {
    @Rule public TemporaryFolder tmp = new TemporaryFolder();
    private CoreRuntime core;
    private DeviceOwnerCapability cap;

    private static final class FakeDevice implements OwnerDevice {
        boolean admin, owner, feature = true;
        final List<String> calls = new ArrayList<>();
        @Override public boolean adminActive() { return admin; }
        @Override public boolean isOwner() { return owner; }
        @Override public boolean adminFeature() { return feature; }
        @Override public void lockNow() { calls.add("lockNow"); }
        @Override public void reboot() { calls.add("reboot"); }
    }

    @Before public void setUp() throws Exception {
        core = TestCore.create(tmp.newFolder());
        cap = new DeviceOwnerCapability();
        assertEquals("device-owner", cap.name());
        core.add(cap);
        core.prepare(new JSONObject());
    }

    @After public void tearDown() {
        cap.stop();
        TestCore.releaseMainThread();
    }

    private DeviceAdminAccess admin() { return core.services().find(DeviceAdminAccess.class); }

    @Test public void providesDeviceAdminAccessAndItsStatusRoute() {
        assertNotNull(admin());
        assertTrue(core.router().routes().contains("GET /device-owner"));
    }

    @Test public void withNoDevicePolicyServiceNothingIsClaimedAndNothingRuns() {
        // JVM: no Android context, so no device.
        assertFalse(admin().adminActive());
        assertFalse(admin().isOwner());
        assertFalse(admin().adminFeature());
        try {
            admin().reboot();
            fail("expected UnsupportedException");
        } catch (UnsupportedException e) {
            assertEquals("device owner required", e.getMessage());
        }
        try {
            admin().lockNow();
            fail("expected UnsupportedException");
        } catch (UnsupportedException e) {
            assertEquals("device admin required", e.getMessage());
        }
    }

    @Test public void rebootNeedsOwnerAndLockNowNeedsAnActiveAdmin() {
        FakeDevice d = new FakeDevice();
        cap.useDeviceForTest(d);
        d.admin = true;
        admin().lockNow();
        try {
            admin().reboot();
            fail("an admin that is not owner cannot reboot");
        } catch (UnsupportedException e) {
            assertEquals("device owner required", e.getMessage());
        }
        d.owner = true;
        admin().reboot();
        assertEquals(java.util.Arrays.asList("lockNow", "reboot"), d.calls);
    }

    @Test public void statusSaysWhatTheDeviceIsAndHowToSetAndReleaseIt() throws Exception {
        FakeDevice d = new FakeDevice();
        d.admin = true;
        d.owner = true;
        cap.useDeviceForTest(d);
        JSONObject r = TestCore.call(core, "GET", "/device-owner", null, null);
        assertEquals(200, r.getInt("_status"));
        assertTrue(r.getBoolean("ok"));
        assertTrue(r.getBoolean("deviceOwner"));
        assertTrue(r.getBoolean("adminActive"));
        assertTrue(r.getBoolean("adminFeature"));
        assertTrue(r.getString("adminComponent").endsWith("/" + DeviceOwner.ADMIN_RECEIVER));
        assertTrue(r.getString("setCommand").startsWith("adb shell dpm set-device-owner "));
        assertTrue(r.getString("releaseCommand").contains("-a " + DeviceOwner.RELEASE_ACTION + " -n "));
        assertTrue(r.getString("releaseCommand").endsWith("/" + DeviceOwner.RELEASE_RECEIVER));
        assertTrue("nothing was called on the device to answer", d.calls.isEmpty());
    }
}
