package net.kckern.daylight.cap.location.shell;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.provider.Settings;
import android.util.TypedValue;
import android.view.Gravity;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

import net.kckern.daylight.api.PayloadPort;
import net.kckern.daylight.shellkit.Buttons;
import net.kckern.daylight.shellkit.DaylightTheme;
import net.kckern.daylight.shellkit.Space;

import org.json.JSONObject;

import java.util.List;

/**
 * What the trail needs, one step at a time, in Android's order: location access, then
 * "Allow all the time" (from Android 11 that is the system's settings page), physical
 * activity, notifications, "Unrestricted" battery, and location turned on. Each tap of
 * Continue asks for the first step still missing; the list redraws when the person
 * comes back. Nothing is asked at install. Not exported: opened by this app's own
 * "Location needs" notice (daylight://location/setup) and nothing else.
 */
public final class LocationSetupActivity extends Activity {
    private static final int ASK = 41;
    private DaylightTheme t;
    private LinearLayout list;
    private TextView next;

    public static void open(Context context) {
        context.startActivity(new Intent(context, LocationSetupActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
    }

    @Override protected void attachBaseContext(Context base) {
        super.attachBaseContext(DaylightTheme.wrap(base));
    }

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        if (getActionBar() != null) getActionBar().setDisplayHomeAsUpEnabled(true);
        t = DaylightTheme.of(this);
        ScrollView scroll = new ScrollView(this);
        scroll.setBackgroundColor(t.background);
        LinearLayout column = new LinearLayout(this);
        column.setOrientation(LinearLayout.VERTICAL);
        int pad = px(Space.XL);
        column.setPadding(pad, pad, pad, pad);
        column.addView(text("Location", 28, t.ink));
        column.addView(text("The phone sends where it is to home, so home knows when you leave and arrive. "
                + "It needs each of these. Nothing is sent anywhere else.", 16, t.inkMuted));
        list = new LinearLayout(this);
        list.setOrientation(LinearLayout.VERTICAL);
        list.setPadding(0, px(Space.L), 0, px(Space.L));
        column.addView(list);
        next = Buttons.filled(this, "Continue");
        next.setOnClickListener(v -> askNext());
        column.addView(next);
        TextView later = Buttons.text(this, "Not now");
        later.setOnClickListener(v -> finish());
        column.addView(later);
        scroll.addView(column);
        setContentView(scroll);
    }

    @Override public boolean onNavigateUp() { finish(); return true; }

    @Override protected void onResume() {
        super.onResume();
        redraw();
    }

    private void redraw() {
        JSONObject status = LocationPermissionCheck.status(this);
        List<String> missing = LocationPermissionCheck.missing(status);
        list.removeAllViews();
        for (String step : LocationPermissionCheck.STEPS) {
            boolean done = status.optBoolean(step);
            list.addView(text((done ? "✓  " : "•  ") + LocationPermissionCheck.words(step), 18, done ? t.inkMuted : t.ink));
        }
        if (missing.isEmpty()) {
            next.setText("Done");
            next.setOnClickListener(v -> finish());
        }
        // The payload checks again and starts the trail as soon as it can.
        new Thread(() -> {
            try { PayloadPort.named(LocationUploadJob.PORT).call("{\"op\":\"recheck\"}", 0); } catch (Exception notReady) { }
        }, "Daylight-location-setup").start();
    }

    private void askNext() {
        List<String> missing = LocationPermissionCheck.missing(LocationPermissionCheck.status(this));
        if (missing.isEmpty()) { finish(); return; }
        try {
            switch (missing.get(0)) {
                case "fine":
                    requestPermissions(new String[] { LocationPermissionCheck.FINE, LocationPermissionCheck.COARSE }, ASK);
                    break;
                case "background":
                    // Android 11+ shows its own settings page for this one; the person picks "Allow all the time".
                    requestPermissions(new String[] { LocationPermissionCheck.BACKGROUND }, ASK);
                    break;
                case "activity":
                    requestPermissions(new String[] { LocationPermissionCheck.ACTIVITY }, ASK);
                    break;
                case "notifications":
                    requestPermissions(new String[] { LocationPermissionCheck.NOTIFICATIONS }, ASK);
                    break;
                case "batteryExempt":
                    startActivity(new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS,
                            Uri.parse("package:" + getPackageName())));
                    break;
                case "locationOn":
                    startActivity(new Intent(Settings.ACTION_LOCATION_SOURCE_SETTINGS));
                    break;
                default:
                    break;
            }
        } catch (RuntimeException noSuchScreen) {
            // A phone without that settings screen: open this app's own page instead.
            startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getPackageName())));
        }
    }

    @Override public void onRequestPermissionsResult(int code, String[] permissions, int[] results) {
        redraw();
    }

    private TextView text(String s, int sp, int color) {
        TextView v = new TextView(this);
        v.setText(s);
        v.setTextSize(TypedValue.COMPLEX_UNIT_SP, sp);
        v.setTextColor(color);
        v.setGravity(Gravity.START);
        v.setPadding(0, px(Space.XS), 0, px(Space.XS));
        return v;
    }

    private int px(int dp) { return Space.px(getResources().getDisplayMetrics().density, dp); }
}
