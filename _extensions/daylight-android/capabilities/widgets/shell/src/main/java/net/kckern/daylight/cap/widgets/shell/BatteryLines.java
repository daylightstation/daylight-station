package net.kckern.daylight.cap.widgets.shell;

import org.json.JSONObject;

import java.util.Locale;

/**
 * The words of the Battery row on the Devices tab and of its sheet, from the push link's
 * battery status (the payload's port push-battery, {"op":"status"}). Pure.
 */
final class BatteryLines {
    private BatteryLines() { }

    /** The row's line: "Saving battery since 2:05 PM: wake-ups over budget, 2 notifications shown smaller". */
    static String row(JSONObject status) {
        String headline = status == null || !status.optBoolean("ok") ? "" : status.optString("headline", "");
        return headline.isEmpty() ? "Battery use is not measured yet" : headline;
    }

    /** Each measure of the last sample against its budget. */
    static String rates(JSONObject status) {
        JSONObject r = status == null ? null : status.optJSONObject("rates");
        if (r == null) return "No sample yet: the first comes one sample period after the link starts";
        JSONObject b = status.optJSONObject("budgets");
        if (b == null) b = new JSONObject();
        return "Last sample: "
                + measure(r.optDouble("wakeupsPerHour", -1), "wake-ups an hour", "wake-ups", b.optInt("wakeupsPerHour")) + " · "
                + measure(r.optDouble("wakeLockMinPerDay", -1), "min of wake lock a day", "wake-lock time", b.optInt("wakeLockMinPerDay")) + " · "
                + measure(r.optDouble("cpuMinPerDay", -1), "min of CPU a day", "CPU time", b.optInt("cpuMinPerDay"));
    }

    /** One push shown smaller: "2:05 PM · Dryer is done · asked full-screen". */
    static String downgrade(JSONObject d, String time) {
        String title = d.optString("title", "");
        return time + " · " + (title.isEmpty() ? "(no title)" : title) + " · asked " + d.optString("requested", "?");
    }

    private static String measure(double value, String unit, String name, int budget) {
        if (value < 0) return name + " not measured";
        String n = value == Math.rint(value) ? String.valueOf((long) value) : String.format(Locale.ROOT, "%.1f", value);
        return n + " " + unit + " (budget " + budget + ")";
    }
}
