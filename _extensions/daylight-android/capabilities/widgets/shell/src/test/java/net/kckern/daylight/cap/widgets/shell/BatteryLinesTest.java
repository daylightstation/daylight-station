package net.kckern.daylight.cap.widgets.shell;

import static org.junit.Assert.assertEquals;

import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Test;

/** The Battery row on the Connect tab and its sheet, from the payload's push-battery status. */
public class BatteryLinesTest {
    private static JSONObject status(boolean economy) throws Exception {
        return new JSONObject().put("ok", true).put("economy", economy)
                .put("headline", economy ? "Saving battery since 2:05 PM: wake-ups over budget, 2 notifications shown smaller" : "Within the battery budget")
                .put("budgets", new JSONObject().put("wakeupsPerHour", 30).put("wakeLockMinPerDay", 10).put("cpuMinPerDay", 20))
                .put("rates", new JSONObject().put("wakeupsPerHour", 41.0).put("wakeLockMinPerDay", 4.8).put("cpuMinPerDay", -1))
                .put("downgrades", new JSONArray()
                        .put(new JSONObject().put("id", "n2").put("title", "Dryer is done").put("requested", "full-screen").put("at", 2L))
                        .put(new JSONObject().put("id", "n1").put("title", "").put("requested", "wake").put("at", 1L)));
    }

    @Test public void theRowSaysTheHeadline() throws Exception {
        assertEquals("Saving battery since 2:05 PM: wake-ups over budget, 2 notifications shown smaller", BatteryLines.row(status(true)));
        assertEquals("Within the battery budget", BatteryLines.row(status(false)));
        assertEquals("Battery use is not measured yet", BatteryLines.row(new JSONObject().put("ok", false)));
        assertEquals("Battery use is not measured yet", BatteryLines.row(null));
    }

    @Test public void theRatesLineSaysEachMeasureAgainstItsBudget() throws Exception {
        assertEquals("Last sample: 41 wake-ups an hour (budget 30) · 4.8 min of wake lock a day (budget 10) · CPU time not measured",
                BatteryLines.rates(status(true)));
        assertEquals("No sample yet: the first comes one sample period after the link starts",
                BatteryLines.rates(new JSONObject().put("rates", JSONObject.NULL)));
    }

    @Test public void eachDowngradeSaysWhatWasAskedFor() throws Exception {
        JSONArray d = status(true).getJSONArray("downgrades");
        assertEquals("2:05 PM · Dryer is done · asked full-screen", BatteryLines.downgrade(d.getJSONObject(0), "2:05 PM"));
        assertEquals("2:01 PM · (no title) · asked wake", BatteryLines.downgrade(d.getJSONObject(1), "2:01 PM"));
    }
}
