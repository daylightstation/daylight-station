package dev.daylightstation.daylight.cap.lockdown;

import android.app.ActivityManager;
import android.app.admin.DevicePolicyManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageManager;
import android.os.Build;

import dev.daylightstation.daylight.core.UnsupportedException;

/** DevicePolicy over DevicePolicyManager. Reads tolerate a device with no device-policy service. */
final class AndroidDevicePolicy implements DevicePolicy {
    static final String ADMIN_CLASS = "dev.daylightstation.daylight.cap.lockdown.shell.DaylightAdminReceiver";

    private final Context context;
    private final DevicePolicyManager dpm;
    private final ActivityManager activities;
    private final ComponentName admin;

    AndroidDevicePolicy(Context context) {
        this.context = context;
        dpm = (DevicePolicyManager) context.getSystemService(Context.DEVICE_POLICY_SERVICE);
        activities = (ActivityManager) context.getSystemService(Context.ACTIVITY_SERVICE);
        admin = new ComponentName(context.getPackageName(), ADMIN_CLASS);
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

    @Override public boolean lockTaskActive() {
        try { return activities != null && activities.getLockTaskModeState() == ActivityManager.LOCK_TASK_MODE_LOCKED; }
        catch (Exception e) { return false; }
    }

    @Override public int sdk() { return Build.VERSION.SDK_INT; }

    @Override public void lockNow() { required().lockNow(); }

    @Override public void reboot() { required().reboot(admin); }

    @Override public void addPersistentPreferredHome(String packageName, String className) {
        IntentFilter filter = new IntentFilter(Intent.ACTION_MAIN);
        filter.addCategory(Intent.CATEGORY_HOME);
        filter.addCategory(Intent.CATEGORY_DEFAULT);
        required().addPersistentPreferredActivity(admin, filter, new ComponentName(packageName, className));
    }

    @Override public void clearPersistentPreferredActivities(String packageName) {
        required().clearPackagePersistentPreferredActivities(admin, packageName);
    }

    @Override public void setLockTaskPackages(String[] packages) { required().setLockTaskPackages(admin, packages); }

    @Override public void setLockTaskFeatures(int features) {
        if (Build.VERSION.SDK_INT >= 28) required().setLockTaskFeatures(admin, features);
    }

    @Override public void setKeyguardDisabled(boolean disabled) { required().setKeyguardDisabled(admin, disabled); }

    @Override public boolean setStatusBarDisabled(boolean disabled) { return required().setStatusBarDisabled(admin, disabled); }

    @Override public void addUserRestriction(String restriction) { required().addUserRestriction(admin, restriction); }

    @Override public void clearUserRestriction(String restriction) { required().clearUserRestriction(admin, restriction); }

    @Override public void setApplicationHidden(String packageName, boolean hidden) {
        required().setApplicationHidden(admin, packageName, hidden);
    }

    @Override public boolean isApplicationHidden(String packageName) { return required().isApplicationHidden(admin, packageName); }

    @Override public void transferOwnership(String packageName, String className) {
        if (Build.VERSION.SDK_INT < 28) throw new UnsupportedException("transferOwnership needs Android 9 (API 28)");
        required().transferOwnership(admin, new ComponentName(packageName, className), null);
    }

    @Override public void setUninstallBlocked(String packageName, boolean blocked) {
        required().setUninstallBlocked(admin, packageName, blocked);
    }

    @Override public boolean isInstalled(String packageName) {
        try { context.getPackageManager().getPackageInfo(packageName, 0); return true; }
        catch (android.content.pm.PackageManager.NameNotFoundException e) { return false; }
    }

    @Override public String uninstall(String packageName) {
        String action = context.getPackageName() + ".UNINSTALL_RESULT." + System.nanoTime();
        java.util.concurrent.CountDownLatch done = new java.util.concurrent.CountDownLatch(1);
        String[] result = { "no answer from the package installer within 30 s" };
        android.content.BroadcastReceiver receiver = new android.content.BroadcastReceiver() {
            @Override public void onReceive(Context c, android.content.Intent i) {
                int status = i.getIntExtra(android.content.pm.PackageInstaller.EXTRA_STATUS, -999);
                String message = i.getStringExtra(android.content.pm.PackageInstaller.EXTRA_STATUS_MESSAGE);
                if (status == android.content.pm.PackageInstaller.STATUS_PENDING_USER_ACTION) {
                    result[0] = "the system asked for a person to confirm: this app is not allowed to uninstall without a prompt";
                } else {
                    result[0] = status == android.content.pm.PackageInstaller.STATUS_SUCCESS ? null
                            : "status " + status + (message == null ? "" : ": " + message);
                }
                done.countDown();
            }
        };
        android.content.IntentFilter filter = new android.content.IntentFilter(action);
        // RECEIVER_NOT_EXPORTED (API 33); the flags argument exists from API 26.
        context.registerReceiver(receiver, filter, Build.VERSION.SDK_INT >= 33 ? 4 : 0);
        try {
            // FLAG_MUTABLE from API 31: the installer adds its status to the intent.
            int flags = android.app.PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? 0x02000000 : 0);
            android.content.Intent intent = new android.content.Intent(action).setPackage(context.getPackageName());
            android.app.PendingIntent pending = android.app.PendingIntent.getBroadcast(context, 0, intent, flags);
            context.getPackageManager().getPackageInstaller().uninstall(packageName, pending.getIntentSender());
            if (!done.await(30, java.util.concurrent.TimeUnit.SECONDS)) return result[0];
            return result[0];
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            return "interrupted";
        } finally {
            try { context.unregisterReceiver(receiver); } catch (Exception ignored) { }
        }
    }
}
