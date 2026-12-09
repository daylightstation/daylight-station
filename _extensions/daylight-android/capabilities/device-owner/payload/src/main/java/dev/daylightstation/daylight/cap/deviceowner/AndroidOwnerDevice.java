package dev.daylightstation.daylight.cap.deviceowner;

import android.app.admin.DevicePolicyManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.pm.PackageManager;

import dev.daylightstation.daylight.api.DeviceOwner;
import dev.daylightstation.daylight.core.UnsupportedException;

/** OwnerDevice over DevicePolicyManager. Reads tolerate a device with no device-policy service. */
final class AndroidOwnerDevice implements OwnerDevice {
    private final Context context;
    private final DevicePolicyManager dpm;
    private final ComponentName admin;

    AndroidOwnerDevice(Context context) {
        this.context = context;
        dpm = (DevicePolicyManager) context.getSystemService(Context.DEVICE_POLICY_SERVICE);
        admin = new ComponentName(context.getPackageName(), DeviceOwner.ADMIN_RECEIVER);
    }

    private DevicePolicyManager required() {
        if (dpm == null) throw new UnsupportedException("this device has no device-policy service");
        return dpm;
    }

    @Override public boolean adminActive() {
        try { return dpm != null && dpm.isAdminActive(admin); } catch (Exception e) { return false; }
    }

    @Override public boolean isOwner() {
        try { return dpm != null && dpm.isDeviceOwnerApp(context.getPackageName()); } catch (Exception e) { return false; }
    }

    @Override public boolean adminFeature() {
        try {
            PackageManager pm = context.getPackageManager();
            return pm != null && pm.hasSystemFeature(PackageManager.FEATURE_DEVICE_ADMIN);
        } catch (Exception e) {
            return false;
        }
    }

    @Override public void lockNow() { required().lockNow(); }

    @Override public void reboot() { required().reboot(admin); }
}
