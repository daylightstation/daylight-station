package net.kckern.daylight.cap.pushreceiver;

import org.json.JSONObject;

/**
 * Shows a household push on this device. Behind an interface so the link runs in JVM
 * tests. Attention levels (wake, full-screen, vibration) are not built yet: a push is
 * shown heads-up when its importance is high or its urgency high or critical, else passive.
 */
interface PushRenderer {
    /** What was shown, for the ack. {@code shown} false: nothing appeared, and the push is not acked. */
    final class Result {
        final boolean shown;
        final String rendered;
        final String requested;
        final String reason;

        Result(boolean shown, String rendered, String requested, String reason) {
            this.shown = shown;
            this.rendered = rendered;
            this.requested = requested;
            this.reason = reason;
        }

        static Result notShown(String requested, String reason) { return new Result(false, "none", requested, reason); }
    }

    Result post(JSONObject notification);

    /** Removes the notification with this id, if shown. */
    void cancel(String id);

    /** Removes every notification shown under this tag. */
    void dismiss(String tag);

    /** The level a notification asks for, before anything lowers it. Pure. */
    static String requested(JSONObject notification) {
        JSONObject p = notification == null ? null : notification.optJSONObject("presentation");
        String importance = p == null ? "default" : p.optString("importance", "default");
        String urgency = notification == null ? "" : notification.optString("urgency", "");
        boolean loud = "high".equals(importance) || "high".equals(urgency) || "critical".equals(urgency);
        return loud ? "heads-up" : "passive";
    }
}
