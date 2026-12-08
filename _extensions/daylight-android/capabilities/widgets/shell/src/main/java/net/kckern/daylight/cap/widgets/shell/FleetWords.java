package net.kckern.daylight.cap.widgets.shell;

import org.json.JSONObject;

/** The words and icons of the Devices tab's Other pane, from the backend's fleet status. */
final class FleetWords {
    private FleetWords() { }

    /** "Online · Up 3 h", "Last heard 2 h ago", "Offline · last heard 40 min ago", "Not heard from yet". */
    static String line(JSONObject m, long now) {
        String state = m.optString("state"), detail = m.optString("detail", ""), seen = m.optString("lastSeenAt", "");
        String heard = seen.isEmpty() || "null".equals(seen) ? "" : ago(seen, now);
        String line;
        switch (state) {
            case "online": line = "Online"; break;
            case "offline": line = heard.isEmpty() ? "Offline" : "Offline · last heard " + heard; break;
            case "quiet": line = "Last heard " + heard; break;
            default: line = "Not heard from yet";
        }
        return detail.isEmpty() ? line : line + " · " + detail;
    }

    /** "just now", "4 min ago", "3 h ago", "2 d ago"; an unreadable time is empty. */
    static String ago(String iso, long now) {
        long at;
        try { at = java.time.Instant.parse(iso).toEpochMilli(); } catch (RuntimeException unreadable) { return ""; }
        long min = Math.max(0, (now - at) / 60_000);
        if (min < 1) return "just now";
        if (min < 60) return min + " min ago";
        long h = min / 60;
        if (h < 48) return h + " h ago";
        return (h / 24) + " d ago";
    }

    /** "12 events in the last 24 h", or what a search found; the app's list says it holds only its warnings and errors. */
    /** How many events the server sends for a drill-down (FleetStatusService.detail's limit). */
    static final int LOG_LIMIT = 40;

    static String eventsNote(int n, int hours, String search, boolean app) {
        String span = hours == 24 ? "the last day" : "the last " + hours + " h";
        if (search != null && !search.trim().isEmpty()) {
            return (n == 0 ? "Nothing" : n + (n == 1 ? " event" : " events")) + " with \u201c" + search.trim() + "\u201d in " + span;
        }
        if (n == 0) return app ? "No warnings or errors in " + span : "No events in " + span;
        // The server sends at most LOG_LIMIT: a full list is the newest of more.
        return (n >= LOG_LIMIT ? "The newest " + n : String.valueOf(n)) + " " + (app ? (n == 1 ? "warning or error" : "warnings and errors") : (n == 1 ? "event" : "events"))
                + " in " + span + (n >= LOG_LIMIT ? "" : ", newest first") + (app ? ". Search to look through everything." : "");
    }

    static int icon(String kind) {
        switch (kind) {
            case "app": return net.kckern.daylight.shellkit.R.drawable.daylight_ic_code;
            case "display": return net.kckern.daylight.shellkit.R.drawable.daylight_ic_tablet;
            case "server": return net.kckern.daylight.shellkit.R.drawable.daylight_ic_desktop;
            case "hub": return net.kckern.daylight.shellkit.R.drawable.daylight_ic_speaker;
            case "bridge": return net.kckern.daylight.shellkit.R.drawable.daylight_ic_walk;
            default: return net.kckern.daylight.shellkit.R.drawable.daylight_ic_nfc;
        }
    }
}
