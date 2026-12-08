package dev.daylightstation.daylight.cap.pushreceiver.shell;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationChannelGroup;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.os.IBinder;
import android.util.Log;

import dev.daylightstation.daylight.shellkit.ShellStart;

import java.io.File;
import java.io.IOException;

/**
 * Keeps the process up for the push link while the screen is off. There is no Firebase,
 * so a push reaches a sleeping phone only over a socket that stays open: this service is
 * in the foreground and holds the shell service so the payload, which owns the socket,
 * stays loaded. It does nothing else. Android requires a notification for a foreground
 * service. It is not ongoing, so on Android 14 and later the owner can swipe it away and
 * the service keeps running; turning its channel ("Connected to home") off hides it for
 * good. Android keeps a foreground service's channel at low importance or above.
 *
 * Started and stopped by the payload (push.background), and after a reboot or an update by
 * PushBootReceiver when the payload last left it on (the marker file). Not exported.
 */
public final class PushLinkService extends Service {
    private static final String TAG = "DaylightPush";
    /**
     * NEVER rename this id. Android remembers the person's choice per channel id: turning
     * "Connected to home" off hides the notice for good, and a new id brings it back on every
     * phone (it happened twice: daylight_push_link, then _muted, then this one). This Device
     * opens this channel's own setting, so the notice can be hidden without touching the rest.
     */
    public static final String CHANNEL = "daylight_push_link_2";
    /** Earlier channels, deleted so an old ongoing notice cannot come back. */
    private static final String[] OLD_CHANNELS = { "daylight_push_link", "daylight_push_link_muted" };
    private static final int NOTIFICATION_ID = 0x50534c;
    /** Present while the payload wants the link kept in the background. Read with no payload loaded. */
    static final String MARKER = "push-link-on";
    /** A drawable of the notifications shell half, found by name. */
    private static final String ICON = "ic_daylight_small";

    private Object held;

    /** Starts the service and leaves the marker. False when Android refused the start. */
    public static boolean start(Context context) {
        try {
            new File(context.getFilesDir(), MARKER).createNewFile();
        } catch (IOException | RuntimeException unwritable) {
            // The link still runs now; only the start after a reboot is lost.
        }
        return startService(context);
    }

    /** Stops the service and removes the marker. */
    public static void stop(Context context) {
        try { new File(context.getFilesDir(), MARKER).delete(); } catch (RuntimeException ignored) { }
        try { context.stopService(new Intent(context, PushLinkService.class)); } catch (RuntimeException ignored) { }
    }

    static boolean wanted(Context context) {
        try { return new File(context.getFilesDir(), MARKER).isFile(); } catch (RuntimeException unreadable) { return false; }
    }

    static boolean startService(Context context) {
        try {
            context.startForegroundService(new Intent(context, PushLinkService.class));
            return true;
        } catch (RuntimeException refused) {
            // Android 12+ refuses a foreground start from the background unless the app is
            // exempt from battery optimization; the next start from the app tries again.
            Log.w(TAG, "push link service start refused: " + refused.getClass().getSimpleName());
            return false;
        }
    }

    @Override public void onCreate() {
        super.onCreate();
        try {
            startForeground(NOTIFICATION_ID, notification());
        } catch (RuntimeException refused) {
            Log.w(TAG, "push link could not go to the foreground: " + refused.getClass().getSimpleName());
            stopSelf();
            return;
        }
        held = ShellStart.hold(this);
    }

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        // Android restarts it after a kill; the payload decides again whether it is wanted.
        return START_STICKY;
    }

    @Override public void onDestroy() {
        ShellStart.release(this, held);
        held = null;
        super.onDestroy();
    }

    @Override public IBinder onBind(Intent intent) { return null; }

    private Notification notification() {
        NotificationManager m = getSystemService(NotificationManager.class);
        if (m != null) {
            String group = "daylight";
            CharSequence label = getApplicationInfo().loadLabel(getPackageManager());
            m.createNotificationChannelGroup(new NotificationChannelGroup(group, label));
            NotificationChannel channel = new NotificationChannel(CHANNEL, "Connected to home", NotificationManager.IMPORTANCE_MIN);
            channel.setDescription("Keeps the link that brings household notifications. Turn this off to hide the notice; the link keeps running.");
            channel.setSound(null, null);
            channel.enableVibration(false);
            channel.setShowBadge(false);
            channel.setGroup(group);
            m.createNotificationChannel(channel);
            for (String old : OLD_CHANNELS) {
                try {
                    m.deleteNotificationChannel(old);
                } catch (RuntimeException inUse) {
                    // Android refuses while a foreground service still shows on it; the next start retries.
                }
            }
        }
        int icon = getResources().getIdentifier(ICON, "drawable", getPackageName());
        Notification.Builder b = new Notification.Builder(this, CHANNEL)
                .setSmallIcon(icon != 0 ? icon : android.R.drawable.stat_notify_sync)
                .setContentTitle("Connected to home")
                .setShowWhen(false);
        Intent open = getPackageManager().getLaunchIntentForPackage(getPackageName());
        if (open != null) {
            b.setContentIntent(PendingIntent.getActivity(this, NOTIFICATION_ID, open,
                    PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT));
        }
        return b.build();
    }
}
