package dev.daylightstation.daylight.cap.midibridge;

import org.json.JSONException;
import org.json.JSONObject;

/**
 * One pass of the piano doctor over the five layers between the piano and the page,
 * each with its own witness. The first layer that fails is the verdict.
 *
 * <pre>
 *   1 router reachable      its state API answers
 *   2 piano on its USB      the router lists `usb` among its active inputs
 *   3 tablet linked         Android says CONNECTED and the router has a Bluetooth MIDI client
 *   4 delivery              the piano echoes the probe note
 *   5 page listening        the page is subscribed and took from the bridge lately
 * </pre>
 *
 * Layers 1 and 2 are unknown (null) when no router address is set; they are then
 * skipped rather than failed.
 */
final class DoctorCheck {
    static final String OK = "ok";
    static final String JAMCORDER_UNREACHABLE = "jamcorder-unreachable";
    static final String PIANO_OFF_USB = "piano-off-usb";
    static final String BLE_DOWN = "ble-down";
    static final String BLE_ZOMBIE = "ble-zombie";
    static final String PAGE_DEAF = "page-deaf";

    static final String ECHO_OK = "ok";
    static final String ECHO_TIMEOUT = "timeout";
    static final String ECHO_NOT_SENT = "not-sent";

    /** A visible page that has not polled the bridge for this long is deaf. It polls every second. */
    static final long PAGE_STALE_MS = 10_000;

    long atMs;
    String source;
    Boolean jamcorderUp;
    Boolean pianoOnUsb;
    boolean bleConnected;
    Boolean jamcorderSeesTablet;
    String echo = ECHO_NOT_SENT;
    long bytesInSinceLast;
    boolean pageVisible;
    boolean pageSubscribed;
    long pageLastFrameAgoMs = -1;
    long jamcorderUptimeS = -1;
    int bleReconnects;
    long bleUptimeS;
    Integer wifiRssi;
    String thermal;
    String verdict;

    /** The first failing layer. */
    static String verdictOf(DoctorCheck c) {
        if (Boolean.FALSE.equals(c.jamcorderUp)) return JAMCORDER_UNREACHABLE;
        if (Boolean.FALSE.equals(c.pianoOnUsb)) return PIANO_OFF_USB;
        if (!c.bleConnected) return BLE_DOWN;
        if (Boolean.FALSE.equals(c.jamcorderSeesTablet) || !ECHO_OK.equals(c.echo)) return BLE_ZOMBIE;
        if (c.pageVisible && (!c.pageSubscribed || c.pageLastFrameAgoMs < 0 || c.pageLastFrameAgoMs > PAGE_STALE_MS))
            return PAGE_DEAF;
        return OK;
    }

    static boolean bluetooth(String verdict) { return BLE_DOWN.equals(verdict) || BLE_ZOMBIE.equals(verdict); }

    /** Only these verdicts have a fix the app may apply. The piano's power and the router are a person's. */
    static boolean fixable(String verdict) { return bluetooth(verdict) || PAGE_DEAF.equals(verdict); }

    /** What the page tells a person, or null when there is nothing for them to do. */
    static String advice(String verdict) {
        if (PIANO_OFF_USB.equals(verdict)) return "Turn the piano off and on again.";
        if (JAMCORDER_UNREACHABLE.equals(verdict)) return "The MIDI box is off or restarting. Wait a minute.";
        return null;
    }

    JSONObject toJson() throws JSONException {
        return new JSONObject()
                .put("verdict", verdict)
                .put("source", source)
                .put("jamcorderUp", nullable(jamcorderUp))
                .put("pianoOnUsb", nullable(pianoOnUsb))
                .put("bleConnected", bleConnected)
                .put("jamcorderSeesTablet", nullable(jamcorderSeesTablet))
                .put("echo", echo)
                .put("bytesInSinceLast", bytesInSinceLast)
                .put("pageSubscribed", pageVisible ? pageSubscribed : JSONObject.NULL)
                .put("pageLastFrameAgoMs", pageVisible ? pageLastFrameAgoMs : JSONObject.NULL)
                .put("pageVisible", pageVisible)
                .put("jamcorderUptimeS", jamcorderUptimeS)
                .put("bleReconnects", bleReconnects)
                .put("bleUptimeS", bleUptimeS)
                .put("wifiRssi", nullable(wifiRssi))
                .put("thermal", nullable(thermal));
    }

    private static Object nullable(Object v) { return v == null ? JSONObject.NULL : v; }
}
