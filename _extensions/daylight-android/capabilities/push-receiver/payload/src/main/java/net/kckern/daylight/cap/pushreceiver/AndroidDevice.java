package net.kckern.daylight.cap.pushreceiver;

import android.app.NotificationManager;
import android.content.Context;
import android.os.Build;

import net.kckern.daylight.cap.pushreceiver.shell.PushLinkService;
import net.kckern.daylight.shellkit.AppVisibility;

/** The phone: the installed shell's link service and window tracking, and the notification grants. */
final class AndroidDevice implements PushReceiverCapability.Device {
    private final Context context;
    private AppVisibility.Listener listener;

    AndroidDevice(Context context) {
        this.context = context.getApplicationContext();
        // Fails here, not later, on a shell without the push half (caught by the capability).
        PushLinkService.class.getName();
        AppVisibility.class.getName();
    }

    @Override public boolean visible() { return AppVisibility.visible(context); }

    @Override public boolean notificationsAllowed() {
        NotificationManager m = context.getSystemService(NotificationManager.class);
        return m != null && m.areNotificationsEnabled();
    }

    @Override public boolean fullScreenAllowed() {
        if (Build.VERSION.SDK_INT < 34) return true;
        NotificationManager m = context.getSystemService(NotificationManager.class);
        return m != null && m.canUseFullScreenIntent();
    }

    @Override public void keepInBackground(boolean on) {
        if (on) PushLinkService.start(context); else PushLinkService.stop(context);
    }

    @Override public synchronized void watchVisibility(Runnable onChange) {
        unwatchVisibility();
        listener = visible -> onChange.run();
        AppVisibility.watch(context, listener);
    }

    @Override public synchronized void unwatchVisibility() {
        if (listener != null) AppVisibility.unwatch(listener);
        listener = null;
    }
}
