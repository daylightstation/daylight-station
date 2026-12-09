package dev.daylightstation.daylight.cap.deviceowner.shell;

import android.content.Intent;

/** Android maintains this binding for a device-owner app. It starts the shell service. */
public final class DaylightOwnerService extends android.app.admin.DeviceAdminService {
    @Override public void onCreate() {
        super.onCreate();
        try {
            startForegroundService(new Intent().setClassName(this, "dev.daylightstation.daylight.shell.ShellService"));
        } catch (Exception ignored) { }
    }
}
