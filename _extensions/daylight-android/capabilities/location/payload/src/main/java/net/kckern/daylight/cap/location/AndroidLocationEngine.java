package net.kckern.daylight.cap.location;

import android.content.Context;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.wifi.WifiInfo;
import android.net.wifi.WifiManager;

import net.kckern.daylight.cap.location.shell.LocationEngineGms;
import net.kckern.daylight.cap.location.shell.LocationPermissionCheck;
import net.kckern.daylight.cap.location.shell.LocationSetupActivity;
import net.kckern.daylight.cap.location.shell.LocationSpool;
import net.kckern.daylight.cap.location.shell.LocationUploadJob;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.IOException;
import java.util.List;

/** The phone: the installed shell half's Play services calls, spool and jobs. */
final class AndroidLocationEngine implements LocationEngine {
    private final Context context;
    private final File dir;

    AndroidLocationEngine(Context context) {
        this.context = context.getApplicationContext();
        this.dir = LocationSpool.dir(this.context.getFilesDir());
    }

    @Override public boolean apply(JSONObject row) { return LocationEngineGms.apply(context, row); }

    @Override public boolean watchActivity(boolean on) { return LocationEngineGms.watchActivity(context, on); }

    @Override public boolean setFences(JSONArray fences) { return LocationEngineGms.setFences(context, fences); }

    @Override public void stopAll() {
        LocationEngineGms.stopAll(context);
        LocationUploadJob.cancelAll(context);
    }

    @Override public void scheduleHeartbeat(int minutes) { LocationUploadJob.scheduleHeartbeat(context, minutes); }

    @Override public void writeTable(JSONObject table) throws IOException { LocationSpool.writeRequests(dir, table); }

    @Override public JSONObject permissions() { return LocationPermissionCheck.status(context); }

    @Override public String activity() { return LocationSpool.activity(dir); }

    @Override public List<JSONObject> take() { return LocationSpool.take(dir); }

    @Override public void taken() { LocationSpool.taken(dir); }

    @Override public String installId() { return LocationSpool.installId(dir); }

    @SuppressWarnings("deprecation")
    @Override public boolean onWifi(String ssid) {
        if (ssid == null || ssid.isEmpty()) return false;
        try {
            WifiManager wifi = context.getSystemService(WifiManager.class);
            WifiInfo info = wifi == null ? null : wifi.getConnectionInfo();
            String now = info == null ? null : info.getSSID();
            if (now == null) return false;
            if (now.length() >= 2 && now.startsWith("\"") && now.endsWith("\"")) now = now.substring(1, now.length() - 1);
            return ssid.equals(now);
        } catch (RuntimeException unknown) {
            return false;
        }
    }

    @Override public boolean networkUp() {
        try {
            ConnectivityManager cm = context.getSystemService(ConnectivityManager.class);
            if (cm == null) return true;
            Network active = cm.getActiveNetwork();
            if (active == null) return false;
            NetworkCapabilities caps = cm.getNetworkCapabilities(active);
            return caps != null && caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET);
        } catch (RuntimeException unknown) {
            return true;
        }
    }

    @Override public String appVersion() {
        try { return context.getPackageManager().getPackageInfo(context.getPackageName(), 0).versionName; }
        catch (Exception unknown) { return null; }
    }

    @Override public void openSetup() { LocationSetupActivity.open(context); }
}
