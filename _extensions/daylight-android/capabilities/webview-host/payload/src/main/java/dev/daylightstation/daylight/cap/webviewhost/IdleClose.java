package dev.daylightstation.daylight.cap.webviewhost;

/**
 * webview.closeIdleSec: on a device whose home is the native home (the tablet), the kiosk
 * window is opened over it for a cast and closes by itself once nothing has happened in it
 * for that long, so the device is back on its locked home. Nothing has happened means no
 * touch, no key, no page load, and no sound playing. 0 (every kiosk's default) never closes.
 * Pure.
 */
final class IdleClose {
    /** How often the window checks, while it is in front. */
    static final long CHECK_MS = 15_000L;

    private IdleClose() { }

    static boolean due(long nowMs, long lastActivityMs, int idleSec, boolean soundPlaying) {
        if (idleSec <= 0 || soundPlaying) return false;
        return nowMs - lastActivityMs >= idleSec * 1000L;
    }
}
