package dev.daylightstation.daylight.cap.nativehome;

import static org.junit.Assert.*;

import dev.daylightstation.daylight.core.CoreRuntime;
import dev.daylightstation.daylight.core.spi.DeviceAdminAccess;
import dev.daylightstation.daylight.core.spi.OwnerPolicyControl;
import dev.daylightstation.daylight.core.spi.OwnerPolicyHolder;
import dev.daylightstation.daylight.core.testing.TestCore;

import org.json.JSONObject;
import org.junit.After;
import org.junit.Before;
import org.junit.Rule;
import org.junit.Test;
import org.junit.rules.TemporaryFolder;

import java.util.ArrayList;
import java.util.List;

public class NativeHomeCapabilityTest {
    @Rule public TemporaryFolder tmp = new TemporaryFolder();
    private CoreRuntime core;
    private NativeHomeCapability cap;
    private final FakePolicy policy = new FakePolicy();
    private boolean owner = true;
    private String hold;

    private static final class FakePolicy implements HomePolicy {
        String alias = "disabled";
        boolean preferred;
        String failPrefer;
        final List<String> calls = new ArrayList<>();
        @Override public String aliasState() { return alias; }
        @Override public String setAlias(boolean enabled) { calls.add("alias " + enabled); alias = enabled ? "enabled" : "disabled"; return null; }
        @Override public String preferHome() { calls.add("prefer"); if (failPrefer != null) return failPrefer; preferred = true; return null; }
        @Override public String clearPreferred() { calls.add("clear"); preferred = false; return null; }
    }

    @Before public void setUp() throws Exception {
        core = TestCore.create(tmp.newFolder());
        core.services().provide(DeviceAdminAccess.class, new DeviceAdminAccess() {
            @Override public boolean adminActive() { return owner; }
            @Override public boolean isOwner() { return owner; }
            @Override public boolean adminFeature() { return true; }
            @Override public void lockNow() { }
            @Override public void reboot() { }
        });
        core.services().provide(OwnerPolicyControl.class, new OwnerPolicyControl() {
            @Override public String releaseAll(String why) { hold = why; return holder().releaseOwnerPolicy(); }
            @Override public String hold() { return hold; }
        });
        cap = new NativeHomeCapability();
        assertEquals("native-home", cap.name());
        core.add(cap);
        core.prepare(new JSONObject());
        cap.usePolicyForTest(policy);
    }

    @After public void tearDown() {
        cap.stop();
        TestCore.releaseMainThread();
    }

    private OwnerPolicyHolder holder() {
        for (OwnerPolicyHolder h : core.services().all(OwnerPolicyHolder.class)) if ("native-home".equals(h.name())) return h;
        return null;
    }

    @Test public void asOwnerItEnablesTheAliasAndMakesItThePreferredHome() throws Exception {
        cap.start();
        assertEquals("enabled", policy.alias);
        assertTrue(policy.preferred);
        JSONObject s = TestCore.get(core, "/home");
        assertTrue(s.getBoolean("claimed"));
        assertEquals("enabled", s.getString("alias"));
        assertTrue(s.isNull("ownerHold"));
    }

    @Test public void withoutOwnershipOrUnderAHoldItClaimsNothing() throws Exception {
        owner = false;
        cap.start();
        assertTrue(policy.calls.isEmpty());
        assertFalse(TestCore.get(core, "/home").getBoolean("claimed"));
        owner = true;
        hold = "crash loop: 5 starts in a row";
        cap.apply();
        assertTrue("a hold set by the shell's crash guard holds across payloads", policy.calls.isEmpty());
        assertEquals("crash loop: 5 starts in a row", TestCore.get(core, "/home").getString("ownerHold"));
    }

    @Test public void releaseHandsHomeBackAndResumeClaimsItAgain() throws Exception {
        cap.start();
        assertNull(core.services().find(OwnerPolicyControl.class).releaseAll("released by request"));
        assertEquals("disabled", policy.alias);
        assertFalse(policy.preferred);
        assertFalse(TestCore.get(core, "/home").getBoolean("claimed"));
        hold = null;
        assertNull(holder().resumeOwnerPolicy());
        assertEquals("enabled", policy.alias);
        assertTrue(policy.preferred);
    }

    @Test public void aRefusedPreferenceIsReportedOnceAndOnResume() throws Exception {
        policy.failPrefer = "SecurityException: not owner";
        cap.start();
        cap.apply();
        JSONObject s = TestCore.get(core, "/home");
        assertFalse(s.getBoolean("claimed"));
        assertEquals("SecurityException: not owner", s.getString("error"));
        assertEquals("SecurityException: not owner", holder().resumeOwnerPolicy());
        long notes = ((dev.daylightstation.daylight.core.testing.FakeShell) core.shell()).notes.stream()
                .filter(n -> n.contains("HOME not claimed")).count();
        assertEquals("the same failure is noted once", 1, notes);
    }

    @Test public void theClaimCanBeSwitchedOff() throws Exception {
        core.settings().set(NativeHomeCapability.CLAIM, false);
        cap.start();
        assertTrue(policy.calls.isEmpty());
    }
}
