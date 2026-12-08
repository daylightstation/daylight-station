package net.kckern.daylight.cap.pushreceiver;

import net.kckern.daylight.core.SettingsRegistry;

/**
 * The push link's settings.
 *
 *   push.enabled               the link at all. Off: pushes come through Home Assistant only.
 *   push.background            keep the link with the app closed and the screen off (the
 *                              "high-priority push" setting): a foreground service with a
 *                              "Connected to home" notice. Off: pushes reach the app only
 *                              while it is open, and Home Assistant covers the rest.
 *   push.attentionMax          the loudest a push may be on this device (passive, heads-up,
 *                              wake, full-screen). Told to home in the hello; AttentionRenderer
 *                              lowers anything louder and the ack says device_max.
 *   push.helloSec              the hello interval while the app is on screen.
 *   push.helloBackgroundSec    the hello interval otherwise. Home counts a device gone after
 *                              2.5 intervals (at most 900 s), so 360 is the longest allowed.
 */
final class PushSettings {
    static final String ENABLED = "push.enabled";
    static final String BACKGROUND = "push.background";
    static final String ATTENTION_MAX = "push.attentionMax";
    static final String HELLO_SEC = "push.helloSec";
    static final String HELLO_BACKGROUND_SEC = "push.helloBackgroundSec";

    static final String[] ATTENTION_LEVELS = { "passive", "heads-up", "wake", "full-screen" };

    private PushSettings() { }

    static void declare(SettingsRegistry s) {
        s.declare(ENABLED, SettingsRegistry.Type.BOOLEAN, true);
        s.declare(BACKGROUND, SettingsRegistry.Type.BOOLEAN, true);
        s.declare(ATTENTION_MAX, SettingsRegistry.Type.STRING, "full-screen", SettingsRegistry.oneOf(ATTENTION_LEVELS));
        s.declare(HELLO_SEC, SettingsRegistry.Type.INTEGER, 30, SettingsRegistry.range(15, 120));
        s.declare(HELLO_BACKGROUND_SEC, SettingsRegistry.Type.INTEGER, 240, SettingsRegistry.range(60, 360));
    }

    static int helloSec(SettingsRegistry s, boolean visible) {
        return (Integer) s.get(visible ? HELLO_SEC : HELLO_BACKGROUND_SEC);
    }
}
