package net.kckern.daylight.cap.pushreceiver;

import static org.junit.Assert.*;

import net.kckern.daylight.core.CoreRuntime;
import net.kckern.daylight.core.backend.Backend;
import net.kckern.daylight.core.testing.TestCore;

import org.json.JSONObject;
import org.junit.Before;
import org.junit.Rule;
import org.junit.Test;
import org.junit.rules.TemporaryFolder;

import java.util.ArrayList;
import java.util.List;

public class PushReceiverCapabilityTest {
    @Rule public TemporaryFolder tmp = new TemporaryFolder();

    static final class FakeDevice implements PushReceiverCapability.Device {
        boolean visible = true;
        final List<Boolean> background = new ArrayList<>();
        Runnable onChange;
        @Override public boolean visible() { return visible; }
        @Override public boolean notificationsAllowed() { return true; }
        @Override public boolean fullScreenAllowed() { return false; }
        @Override public void keepInBackground(boolean on) { background.add(on); }
        @Override public void watchVisibility(Runnable r) { onChange = r; }
        @Override public void unwatchVisibility() { onChange = null; }
    }

    private CoreRuntime core;
    private FakeDevice device;
    private PushLinkTest.FakeTransport transport;
    private PushLinkTest.ManualScheduler clock;
    private PushReceiverCapability cap;

    @Before public void setUp() throws Exception {
        core = TestCore.create(tmp.newFolder());
        device = new FakeDevice();
        transport = new PushLinkTest.FakeTransport();
        clock = new PushLinkTest.ManualScheduler();
        cap = new PushReceiverCapability(device, transport, new PushLinkTest.FakeRenderer(), clock);
        core.add(cap);
        core.prepare(new JSONObject()
                .put(Backend.BASE_URL, "https://home.example")
                .put(Backend.USER, "kim"));
    }

    @Test public void connectsToTheBusAndSaysWhoItIsWithTheIntervalForTheScreen() throws Exception {
        cap.start();
        assertEquals("wss://home.example/ws", transport.urls.get(0));
        transport.last().events.opened();
        JSONObject h = new JSONObject(transport.last().sent.get(0));
        assertEquals("kim", h.getString("username"));
        assertEquals("test", h.getString("deviceId"));
        assertEquals(30, h.getInt("helloEverySec"));
        assertEquals("full-screen", h.getJSONObject("caps").getString("attentionMax"));
        assertFalse(h.getJSONObject("caps").getBoolean("fullScreen"));
        assertTrue(h.getString("installId").matches("[a-f0-9-]{36}"));
        device.visible = false;
        device.onChange.run();
        assertEquals(240, new JSONObject(transport.last().sent.get(1)).getInt("helloEverySec"));
        assertEquals(java.util.Collections.singletonList(true), device.background);
    }

    @Test public void theInstallIdIsKeptAcrossStarts() throws Exception {
        cap.start();
        transport.last().events.opened();
        String first = new JSONObject(transport.last().sent.get(0)).getString("installId");
        cap.stop();
        cap.start();
        transport.last().events.opened();
        assertEquals(first, new JSONObject(transport.last().sent.get(0)).getString("installId"));
    }

    @Test public void backgroundOffStopsTheServiceAndEnabledOffClosesTheLink() throws Exception {
        cap.start();
        transport.last().events.opened();
        core.settings().set(PushSettings.BACKGROUND, false);
        assertEquals(false, device.background.get(device.background.size() - 1));
        assertFalse(transport.last().closed);
        core.settings().set(PushSettings.ENABLED, false);
        assertTrue(transport.last().closed);
    }

    @Test public void noUserMeansNoLink() throws Exception {
        core.settings().set(Backend.USER, "");
        cap.start();
        assertTrue(transport.sockets.isEmpty());
        assertEquals(false, device.background.get(0));
    }

    @Test public void stopClosesTheSocketAndLeavesTheService() throws Exception {
        cap.start();
        transport.last().events.opened();
        cap.stop();
        assertTrue(transport.last().closed);
        assertNull(device.onChange);
        assertEquals(java.util.Collections.singletonList(true), device.background);
    }

    @Test public void theStatusRouteNeverHoldsTheToken() throws Exception {
        cap.start();
        transport.last().events.opened();
        JSONObject status = TestCore.call(core, "GET", "/push/status", null, null);
        assertTrue(status.toString(), status.getJSONObject("link").getBoolean("connected"));
        assertFalse(status.toString().contains("token"));
    }

    @Test public void withNoAndroidContextNothingStarts() throws Exception {
        CoreRuntime bare = TestCore.create(tmp.newFolder());
        PushReceiverCapability c = new PushReceiverCapability();
        bare.add(c);
        bare.prepare(new JSONObject());
        c.start();
        c.stop();
        assertTrue(TestCore.call(bare, "GET", "/push/status", null, null).isNull("link"));
    }
}
