package net.kckern.daylight.cap.location.shell;

import android.content.Context;
import android.content.pm.PackageManager;
import android.location.LocationManager;
import android.os.Build;
import android.os.PowerManager;

import org.json.JSONException;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;

/**
 * What the trail needs from Android, and the order the setup screen asks for it in.
 * Checked on every payload start and every upload pass; the answer also rides in every
 * batch (client.permissions), so home can name the cause when the trail goes quiet.
 *
 * The order is Android's: fine location before background ("Allow all the time"),
 * which from Android 11 is only granted on the system's own settings page.
 */
public final class LocationPermissionCheck {
    public static final String FINE = "android.permission.ACCESS_FINE_LOCATION";
    public static final String COARSE = "android.permission.ACCESS_COARSE_LOCATION";
    public static final String BACKGROUND = "android.permission.ACCESS_BACKGROUND_LOCATION";
    public static final String ACTIVITY = "android.permission.ACTIVITY_RECOGNITION";
    public static final String NOTIFICATIONS = "android.permission.POST_NOTIFICATIONS";

    /** The steps, in the order they are asked for. Each is also a key of {@link #status}. */
    public static final String[] STEPS = { "fine", "background", "activity", "notifications", "batteryExempt", "locationOn" };

    private LocationPermissionCheck() { }

    /** Each step's state on this phone now. */
    public static JSONObject status(Context context) {
        int sdk = Build.VERSION.SDK_INT;
        boolean fine = granted(context, FINE);
        JSONObject out = new JSONObject();
        try {
            out.put("fine", fine);
            // Before Android 10 a location grant is "all the time"; before 10 activity recognition is not a runtime grant.
            out.put("background", sdk < 29 ? fine : granted(context, BACKGROUND));
            out.put("activity", sdk < 29 || granted(context, ACTIVITY));
            out.put("notifications", sdk < 33 || granted(context, NOTIFICATIONS));
            out.put("batteryExempt", batteryExempt(context));
            out.put("locationOn", locationOn(context));
        } catch (JSONException impossible) {
            throw new IllegalStateException(impossible);
        }
        return out;
    }

    /** The steps not yet done, in order. Pure. */
    public static List<String> missing(Map<String, Boolean> status) {
        List<String> out = new ArrayList<>();
        for (String step : STEPS) if (!Boolean.TRUE.equals(status.get(step))) out.add(step);
        return out;
    }

    public static List<String> missing(JSONObject status) {
        Map<String, Boolean> m = new java.util.HashMap<>();
        for (String step : STEPS) m.put(step, status.optBoolean(step, false));
        return missing(m);
    }

    /** What the person reads for a step. */
    public static String words(String step) {
        switch (step) {
            case "fine": return "Location access";
            case "background": return "Allow all the time";
            case "activity": return "Physical activity";
            case "notifications": return "Notifications";
            case "batteryExempt": return "Unrestricted battery";
            case "locationOn": return "Location turned on";
            default: return step;
        }
    }

    /** The steps the trail cannot work without: it records nothing until these are done. */
    public static boolean canRecord(JSONObject status) {
        return status.optBoolean("fine") && status.optBoolean("background") && status.optBoolean("locationOn");
    }

    static boolean granted(Context context, String permission) {
        try {
            return context.checkSelfPermission(permission) == PackageManager.PERMISSION_GRANTED;
        } catch (RuntimeException unknown) {
            return false;
        }
    }

    static boolean batteryExempt(Context context) {
        try {
            PowerManager pm = context.getSystemService(PowerManager.class);
            return pm != null && pm.isIgnoringBatteryOptimizations(context.getPackageName());
        } catch (RuntimeException unknown) {
            return false;
        }
    }

    static boolean locationOn(Context context) {
        try {
            LocationManager lm = context.getSystemService(LocationManager.class);
            return lm != null && (Build.VERSION.SDK_INT < 28 || lm.isLocationEnabled());
        } catch (RuntimeException unknown) {
            return false;
        }
    }
}
