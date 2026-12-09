package dev.daylightstation.daylight.cap.midibridge;

import static org.junit.Assert.*;

import dev.daylightstation.daylight.core.spi.PianoPageWitness;

import org.json.JSONObject;
import org.junit.Test;

import java.util.ArrayList;
import java.util.List;

public class PianoDoctorTest {
    /** A tablet, router and page that do what the test sets, and remember every rung asked for. */
    static final class FakeEnv implements PianoDoctor.Env {
        long now = 1_000_000L;
        long uptime = 60 * 60_000L;
        boolean routerUp = true, pianoOnUsb = true, linked = true, pageVisible = true, pageSubscribed = true;
        int clients = 1;
        long routerUptimeS = 5000;
        String echo = DoctorCheck.ECHO_OK;
        long bytes;
        Boolean bonded = true;
        boolean autoFix = true;
        /** The rung after which the link is healthy again, or null for never. */
        String healsAt;
        final List<String> rungs = new ArrayList<>();
        int routerReads;

        @Override public long now() { return now; }
        @Override public long uptimeMs() { return uptime; }
        String url = "http://router.test";
        @Override public String jamcorderUrl() { return url; }
        @Override public Jamcorder.State jamcorder(String url) {
            routerReads++;
            return routerUp ? new Jamcorder.State(true, pianoOnUsb, clients, routerUptimeS, null) : Jamcorder.State.unreachable("timeout");
        }
        @Override public boolean bleConnected() { return linked; }
        @Override public int bleReconnects() { return 0; }
        @Override public long bleUptimeS() { return 100; }
        @Override public long bytesIn() { return bytes; }
        @Override public String echo() { return pianoOnUsb && linked ? echo : DoctorCheck.ECHO_TIMEOUT; }
        @Override public PianoPageWitness.State page() { return new PianoPageWitness.State(pageVisible, pageSubscribed, 500); }
        @Override public Integer wifiRssi() { return -50; }
        @Override public String thermal() { return "none"; }
        @Override public Boolean targetBonded() { return bonded; }
        @Override public void applyRung(String rung) {
            rungs.add(rung);
            if (rung.equals(healsAt)) { linked = true; echo = DoctorCheck.ECHO_OK; }
        }
        @Override public boolean resubscribePage() { rungs.add("page-resubscribe"); if ("page-resubscribe".equals(healsAt)) pageSubscribed = true; return true; }
        @Override public boolean reloadPage() { rungs.add("page-reload"); if ("page-reload".equals(healsAt)) pageSubscribed = true; return true; }
        @Override public void sleep(long ms) { now += ms; }
        @Override public boolean stopped() { return false; }
        @Override public boolean autoFix() { return autoFix; }
    }

    static final class Lines implements PianoDoctor.Sink {
        final List<String> msgs = new ArrayList<>();
        final List<JSONObject> data = new ArrayList<>();
        @Override public void emit(String msg, String level, JSONObject d) { msgs.add(msg); data.add(d); }
        int count(String msg) { int n = 0; for (String m : msgs) if (m.equals(msg)) n++; return n; }
        JSONObject last(String msg) {
            for (int i = msgs.size() - 1; i >= 0; i--) if (msgs.get(i).equals(msg)) return data.get(i);
            return null;
        }
    }

    private final FakeEnv env = new FakeEnv();
    private final Lines lines = new Lines();
    private final PianoDoctor doctor = new PianoDoctor(env, lines);

    @Test public void pianoOffUsbWithHealthyBluetoothNeverResetsBluetooth() throws Exception {
        env.pianoOnUsb = false;
        for (int i = 0; i < 5; i++) { env.now += doctor.tick(); }
        JSONObject r = doctor.fix(null, "page");
        assertEquals("piano-off-usb", r.getString("verdict"));
        assertFalse(r.getBoolean("fixed"));
        assertEquals("Turn the piano off and on again.", r.getString("advice"));
        assertTrue("no rung was applied: " + env.rungs, env.rungs.isEmpty());
        JSONObject asked = doctor.fix("L1", "route");
        assertTrue("even a named rung is refused while the piano is away", env.rungs.isEmpty());
        assertEquals("needs-a-person", asked.getString("reason"));
    }

    @Test public void pianoPowerClosesTheIncidentAsManual() throws Exception {
        env.now += doctor.tick();
        env.pianoOnUsb = false;
        long next = doctor.tick();
        assertEquals("the router is asked often while the piano is away", PianoDoctor.FAST_MS, next);
        String id = doctor.incident().id;
        JSONObject opened = lines.last("piano.doctor.incident.opened");
        assertEquals(id, opened.getString("incidentId"));
        assertEquals("piano-off-usb", opened.getString("verdict"));
        assertEquals(true, opened.get("pianoOnUsbBefore"));

        env.now += next;
        int reads = env.routerReads;
        assertEquals(PianoDoctor.FAST_MS, doctor.tick());
        assertEquals("a fast poll reads only the router", reads + 1, env.routerReads);

        env.pianoOnUsb = true;
        env.now += 7_000;
        doctor.tick();
        assertNull(doctor.incident());
        JSONObject manual = lines.last("piano.doctor.manual");
        assertEquals("piano on usb again", manual.getString("observed"));
        assertEquals(id, manual.getString("incidentId"));
        JSONObject closed = lines.last("piano.doctor.incident.closed");
        assertEquals(id, closed.getString("incidentId"));
        assertEquals("manual: piano power", closed.getString("resolvedBy"));
        assertEquals(12_000, closed.getLong("durationMs"));
        assertTrue(env.rungs.isEmpty());
    }

    @Test public void incidentLinesAllCarryOneId() throws Exception {
        doctor.tick();
        env.linked = false;
        env.healsAt = "L2";
        env.now += 60_000;
        doctor.tick();
        String id = doctor.incident().id;
        assertTrue(id.matches("[0-9a-f]{8}"));
        env.now += 60_000;
        doctor.tick();     // second failing check in a row: the automatic fix runs
        assertEquals(java.util.Arrays.asList("L1", "L2"), env.rungs);
        for (int i = 0; i < lines.msgs.size(); i++) {
            String m = lines.msgs.get(i);
            if (m.startsWith("piano.doctor.fix") || m.startsWith("piano.doctor.incident"))
                assertEquals(m, id, lines.data.get(i).getString("incidentId"));
        }
        assertEquals(2, lines.count("piano.doctor.fix.attempt"));
        assertEquals("L2", lines.last("piano.doctor.incident.closed").getString("resolvedBy"));
        assertNull(doctor.incident());
    }

    @Test public void aBlipIsNotFixedAndAPersistentFaultIsFixedWithBackoff() throws Exception {
        env.linked = false;
        doctor.tick();
        assertTrue("one failing check is not enough", env.rungs.isEmpty());
        env.now += 60_000;
        doctor.tick();
        assertEquals(java.util.Arrays.asList("L1", "L2"), env.rungs);   // nothing heals; no unattended re-pair
        env.now += 60_000;
        doctor.tick();
        assertEquals("the next automatic fix waits", 2, env.rungs.size());
        env.now += PianoDoctor.AUTO_BACKOFF_MS[0];
        doctor.tick();
        assertEquals(4, env.rungs.size());
    }

    @Test public void noEchoWithNoRouterToAskIsNotFixedAutomatically() {
        env.url = "";
        env.pianoOnUsb = false;   // switched off, but nothing can say so
        for (int i = 0; i < 4; i++) { env.now += 60_000; doctor.tick(); }
        assertEquals("ble-zombie", doctor.latest().verdict);
        assertTrue(env.rungs.isEmpty());
    }

    @Test public void noAutomaticFixWhenSwitchedOff() {
        env.autoFix = false;
        env.linked = false;
        for (int i = 0; i < 4; i++) { env.now += 60_000; doctor.tick(); }
        assertTrue(env.rungs.isEmpty());
    }

    @Test public void healthyUnchangedChecksAreLoggedAtMostEveryTenMinutes() {
        for (int i = 0; i < 25; i++) { doctor.tick(); env.now += 60_000; }
        // 25 minutes: the first check, then at 10 and 20 minutes.
        assertEquals(3, lines.count("piano.doctor.check"));
        env.linked = false;
        env.autoFix = false;
        doctor.tick();
        assertEquals("a changed verdict is logged at once", 4, lines.count("piano.doctor.check"));
        doctor.check("route");
        assertEquals("a check a person asked for is logged", 5, lines.count("piano.doctor.check"));
    }

    @Test public void aDeafPageIsResubscribedThenReloaded() throws Exception {
        env.pageSubscribed = false;
        env.healsAt = "page-reload";
        JSONObject r = doctor.fix(null, "route");
        assertTrue(r.getBoolean("fixed"));
        assertEquals("page-reload", r.getString("rung"));
        assertEquals(java.util.Arrays.asList("page-resubscribe", "page-reload"), env.rungs);
    }

    @Test public void aNamedRungRunsOnAPassingCheck() throws Exception {
        env.healsAt = "L3";
        JSONObject r = doctor.fix("L3", "route");
        assertEquals(java.util.Collections.singletonList("L3"), env.rungs);
        assertTrue(r.getBoolean("fixed"));
    }

    @Test public void observedRestartsAndReboots() throws Exception {
        env.uptime = 90_000;
        doctor.started();
        assertEquals("tablet reboot", lines.last("piano.doctor.manual").getString("observed"));
        doctor.tick();
        env.routerUptimeS = 30;
        env.bonded = false;
        env.now += 60_000;
        doctor.tick();
        assertTrue(lines.data.stream().anyMatch(d -> "jamcorder restart".equals(d.optString("observed"))));
        assertTrue(lines.data.stream().anyMatch(d -> "pairing changed".equals(d.optString("observed"))));
    }

    @Test public void maintenanceLinesCarryTheIncidentAndCountPresses() throws Exception {
        env.pianoOnUsb = false;
        doctor.tick();
        doctor.maintenance("opened", null);
        doctor.maintenance("action", new JSONObject().put("action", "repair").put("state", "working").put("secret", "x"));
        JSONObject action = lines.last("piano.maintenance.action");
        assertEquals(doctor.incident().id, action.getString("incidentId"));
        assertEquals("piano-off-usb", action.getString("verdict"));
        assertFalse(action.has("secret"));
        assertEquals(1, doctor.incident().presses);
        try { doctor.maintenance("anything", null); fail(); } catch (IllegalArgumentException expected) { }
    }

    @Test public void theSummaryTellsThePageOnlyWhatItShows() throws Exception {
        env.pianoOnUsb = false;
        doctor.tick();
        JSONObject s = doctor.summary();
        assertEquals("piano-off-usb", s.getString("verdict"));
        assertEquals("Turn the piano off and on again.", s.getString("advice"));
        assertFalse(s.getBoolean("fixing"));
        assertFalse(s.has("check"));
    }

    @Test public void onlyAPersonOnTheRouteReachesTheRePair() throws Exception {
        env.linked = false;
        doctor.fix(null, "page");
        assertEquals(java.util.Arrays.asList("L1", "L2"), env.rungs);
        env.rungs.clear();
        doctor.fix(null, "route");
        assertEquals(java.util.Arrays.asList("L1", "L2", "L3"), env.rungs);
    }
}
