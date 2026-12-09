package dev.daylightstation.daylight.cap.midibridge;

import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothDevice;
import android.content.Context;
import android.os.Build;
import android.os.PowerManager;
import android.os.SystemClock;

import dev.daylightstation.daylight.core.CoreContext;
import dev.daylightstation.daylight.core.CrashLog;
import dev.daylightstation.daylight.core.Diag;
import dev.daylightstation.daylight.core.spi.PianoKioskTools;
import dev.daylightstation.daylight.core.spi.PianoPageWitness;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.function.Supplier;

/** The piano doctor's reads and rungs on a real tablet. */
final class DoctorEnv implements PianoDoctor.Env {
    private static final String TAG = "PianoBridge-Doctor";
    static final int JAMCORDER_TIMEOUT_MS = 3000;
    /** How long a rung waits for Android to report the link CONNECTED again. */
    static final long LINK_WAIT_MS = GattLinkGate.CONFIRM_TIMEOUT_MS + 5_000L;
    static final long UNPAIR_WAIT_MS = 10_000L;
    static final int L3_SCAN_MS = 8_000;
    static final long PAIR_WAIT_MS = 45_000L;

    private final Context ctx;
    private final CoreContext core;
    private final MidiConfig config;
    private final Supplier<MidiLink> link;
    private volatile boolean stopped;

    DoctorEnv(Context ctx, CoreContext core, MidiConfig config, Supplier<MidiLink> link) {
        this.ctx = ctx;
        this.core = core;
        this.config = config;
        this.link = link;
    }

    void stop() { stopped = true; }

    @Override public long now() { return System.currentTimeMillis(); }
    @Override public long uptimeMs() { return SystemClock.elapsedRealtime(); }
    @Override public String jamcorderUrl() { return ((String) core.settings().get("doctor.jamcorderUrl")).trim(); }
    @Override public Jamcorder.State jamcorder(String url) { return Jamcorder.fetch(url, JAMCORDER_TIMEOUT_MS); }

    private JSONObject ble() {
        MidiLink l = link.get();
        BleMidiConnector b = l == null ? null : l.getBleConnector();
        return b == null ? new JSONObject() : b.status();
    }

    @Override public boolean bleConnected() { return "CONNECTED".equals(ble().optString("state")); }
    @Override public int bleReconnects() { return ble().optInt("reconnects", 0); }
    @Override public long bleUptimeS() { return ble().optLong("connectedSeconds", 0); }

    @Override public long bytesIn() { MidiLink l = link.get(); return l == null ? 0 : l.midiInBytes(); }

    @Override public String echo() {
        MidiLink l = link.get();
        Loopback lb = l == null ? null : l.getLoopback();
        if (lb == null) return DoctorCheck.ECHO_NOT_SENT;
        JSONObject probe = lb.probeAndWait();
        if (!probe.optBoolean("sent")) return DoctorCheck.ECHO_NOT_SENT;
        return probe.optBoolean("echoed") ? DoctorCheck.ECHO_OK : DoctorCheck.ECHO_TIMEOUT;
    }

    @Override public PianoPageWitness.State page() {
        PianoPageWitness w = core.services().find(PianoPageWitness.class);
        return w == null ? null : w.state();
    }

    @Override public Integer wifiRssi() {
        PianoKioskTools.Wifi wifi = core.services().find(PianoKioskTools.Wifi.class);
        JSONObject snap = wifi == null ? null : wifi.snapshot();
        JSONObject current = snap == null ? null : snap.optJSONObject("current");
        return current == null || !current.has("rssi") ? null : current.optInt("rssi");
    }

    @Override public String thermal() {
        if (Build.VERSION.SDK_INT < 29) return null;
        PowerManager pm = (PowerManager) ctx.getSystemService(Context.POWER_SERVICE);
        if (pm == null) return null;
        switch (pm.getCurrentThermalStatus()) {
            case PowerManager.THERMAL_STATUS_NONE: return "none";
            case PowerManager.THERMAL_STATUS_LIGHT: return "light";
            case PowerManager.THERMAL_STATUS_MODERATE: return "moderate";
            case PowerManager.THERMAL_STATUS_SEVERE: return "severe";
            case PowerManager.THERMAL_STATUS_CRITICAL: return "critical";
            default: return "emergency";
        }
    }

    @Override public Boolean targetBonded() {
        String mac = config.targetMac();
        BluetoothAdapter a = BluetoothAdapter.getDefaultAdapter();
        if (a == null || mac.isEmpty() || !BluetoothAdapter.checkBluetoothAddress(mac)) return null;
        try { return a.getRemoteDevice(mac).getBondState() == BluetoothDevice.BOND_BONDED; }
        catch (RuntimeException e) { return null; }
    }

    @Override public void applyRung(String rung) throws Exception {
        CrashLog.note("DOCTOR", "rung " + rung);
        Diag.log(TAG, "rung " + rung);
        switch (rung) {
            case "L1": {
                // Drop the MIDI device and connect again: both ports reopen fresh.
                BleMidiConnector b = connector();
                b.forget();
                sleep(1200);
                b.connectNow();
                waitConnected();
                return;
            }
            case "L2": {
                // Bounce the tablet's Bluetooth radio, for a stack-level fault the connector cannot clear.
                BluetoothAdapter a = BluetoothAdapter.getDefaultAdapter();
                if (a == null) throw new IllegalStateException("no Bluetooth adapter");
                try { a.disable(); } catch (RuntimeException ignored) { }
                sleep(3000);
                try { a.enable(); } catch (RuntimeException ignored) { }
                sleep(6000);
                BleMidiConnector b = connector();
                b.connectNow();
                waitConnected();
                return;
            }
            case "L3": repair(); return;
            default: throw new IllegalArgumentException("unknown rung " + rung);
        }
    }

    /**
     * L3: forget the router in Android Bluetooth, find it again, pair, and connect the
     * MIDI link to it. The Bluetooth controls do the pairing, so the pairing prompt is
     * confirmed the same way as one started from the panel. Forgetting turns the MIDI
     * link off; the connect at the end turns it on again, whether or not the pairing
     * completed.
     */
    private void repair() throws Exception {
        PianoKioskTools.Bluetooth bt = core.services().find(PianoKioskTools.Bluetooth.class);
        if (bt == null) throw new IllegalStateException("no Bluetooth controls");
        String mac = config.targetMac();
        if (mac.isEmpty()) throw new IllegalStateException("midi.targetMac is not set");
        String failure = null;
        try {
            command(bt, "unpair", new JSONObject().put("address", mac));
            waitBond(bt, mac, "none", UNPAIR_WAIT_MS);
            command(bt, "scan", new JSONObject().put("durationMs", L3_SCAN_MS));
            sleep(L3_SCAN_MS + 500L);
            JSONObject paired = command(bt, "pair", new JSONObject().put("address", mac).put("confirm", true));
            if (!paired.optBoolean("ok")) failure = "pair refused: " + paired.optString("error");
            else if (!waitBond(bt, mac, "bonded", PAIR_WAIT_MS)) {
                JSONObject state = bt.request("", null);
                failure = "pairing did not complete: " + state.optString("lastError", "no answer");
            }
        } finally {
            command(bt, "connect", new JSONObject().put("address", mac).put("profile", "midi"));
            if (!config.bluetoothMidiEnabled()) core.settings().set("midi.enabled", true);
            waitConnected();
        }
        if (failure != null) throw new IllegalStateException(failure);
    }

    private static JSONObject command(PianoKioskTools.Bluetooth bt, String action, JSONObject body) {
        JSONObject r = bt.request(action, body.toString());
        Diag.log(TAG, "L3 " + action + " -> " + (r.optBoolean("ok") ? "ok" : r.optString("error")));
        return r;
    }

    private boolean waitBond(PianoKioskTools.Bluetooth bt, String mac, String bond, long budgetMs) {
        long end = System.currentTimeMillis() + budgetMs;
        while (System.currentTimeMillis() < end && !stopped) {
            JSONArray devices = bt.request("", null).optJSONArray("devices");
            if (devices != null) for (int i = 0; i < devices.length(); i++) {
                JSONObject d = devices.optJSONObject(i);
                if (d != null && mac.equalsIgnoreCase(d.optString("address")) && bond.equals(d.optString("bond"))) return true;
            }
            pause(500);
        }
        return false;
    }

    private BleMidiConnector connector() {
        MidiLink l = link.get();
        BleMidiConnector b = l == null ? null : l.getBleConnector();
        if (b == null) throw new IllegalStateException("no BLE connector");
        return b;
    }

    private void waitConnected() {
        long end = System.currentTimeMillis() + LINK_WAIT_MS;
        while (System.currentTimeMillis() < end && !stopped) {
            if (bleConnected()) return;
            pause(500);
        }
    }

    @Override public boolean resubscribePage() {
        PianoPageWitness w = core.services().find(PianoPageWitness.class);
        return w != null && w.resubscribe();
    }

    @Override public boolean reloadPage() {
        PianoPageWitness w = core.services().find(PianoPageWitness.class);
        return w != null && w.reload();
    }

    @Override public void sleep(long ms) throws InterruptedException { Thread.sleep(ms); }

    private void pause(long ms) {
        try { Thread.sleep(ms); } catch (InterruptedException e) { Thread.currentThread().interrupt(); }
    }

    @Override public boolean stopped() { return stopped || Thread.currentThread().isInterrupted(); }

    @Override public boolean autoFix() { return (Boolean) core.settings().get("doctor.autoFix"); }
}
