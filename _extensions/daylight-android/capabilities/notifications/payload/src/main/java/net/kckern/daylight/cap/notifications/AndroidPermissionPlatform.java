package net.kckern.daylight.cap.notifications;

import android.content.Context;

import net.kckern.daylight.shellkit.AppVisibility;
import net.kckern.daylight.shellkit.SpecialPermissionChecks;

/** The phone: shell-kit's checks and grant screens, and the app's windows coming to the front. */
final class AndroidPermissionPlatform implements NotificationsCapability.PermissionPlatform {
    private final Context context;
    private AppVisibility.Listener listener;

    AndroidPermissionPlatform(Context context) {
        this.context = context.getApplicationContext() == null ? context : context.getApplicationContext();
        // Fails here, not later, on an installed shell without the checks (caught by the capability).
        SpecialPermissionChecks.class.getName();
        AppVisibility.class.getName();
    }

    @Override public boolean granted(String check) { return SpecialPermissionChecks.granted(context, check); }

    @Override public boolean openGrantScreen(String check) { return SpecialPermissionChecks.openGrantScreen(context, check); }

    @Override public synchronized void watchForeground(Runnable onForeground) {
        unwatchForeground();
        listener = visible -> { if (visible) onForeground.run(); };
        AppVisibility.watch(context, listener);
    }

    @Override public synchronized void unwatchForeground() {
        if (listener != null) AppVisibility.unwatch(listener);
        listener = null;
    }
}
