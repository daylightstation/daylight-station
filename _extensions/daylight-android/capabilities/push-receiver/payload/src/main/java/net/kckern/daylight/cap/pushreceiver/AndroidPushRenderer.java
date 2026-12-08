package net.kckern.daylight.cap.pushreceiver;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationChannelGroup;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.service.notification.StatusBarNotification;

import org.json.JSONObject;

import java.net.URLEncoder;
import java.util.function.Supplier;

/**
 * Shows a household push as an Android notification: heads-up on the alerts channel,
 * passive on the household channel. A tag replaces the card shown under it. A tap opens
 * the push's page through this app's link activity, where the link is checked like any
 * other; with no page it opens the app.
 */
final class AndroidPushRenderer implements PushRenderer {
    static final String ALERTS = "daylight_push_alerts";
    static final String PASSIVE = "daylight_push";
    private static final String ICON = "ic_daylight_notice";
    private static final String EXTRA_ID = "net.kckern.daylight.push.id";
    /** Every card of this renderer has Android id 1; the tag tells them apart. */
    private static final int ANDROID_ID = 1;

    private final Context context;
    private final Supplier<String> installKey;

    AndroidPushRenderer(Context context, Supplier<String> installKey) {
        this.context = context;
        this.installKey = installKey;
    }

    private NotificationManager manager() {
        Object m = context.getSystemService(Context.NOTIFICATION_SERVICE);
        return m instanceof NotificationManager ? (NotificationManager) m : null;
    }

    /** Creating a channel that exists changes nothing, so this is safe on every start. */
    void ensureChannels() {
        NotificationManager m = manager();
        if (m == null) return;
        String group = "daylight";
        m.createNotificationChannelGroup(new NotificationChannelGroup(group,
                context.getApplicationInfo().loadLabel(context.getPackageManager())));
        NotificationChannel alerts = new NotificationChannel(ALERTS, "Household alerts", NotificationManager.IMPORTANCE_HIGH);
        alerts.setGroup(group);
        m.createNotificationChannel(alerts);
        NotificationChannel passive = new NotificationChannel(PASSIVE, "Household", NotificationManager.IMPORTANCE_LOW);
        passive.setGroup(group);
        m.createNotificationChannel(passive);
    }

    @Override public Result post(JSONObject n) {
        String requested = PushRenderer.requested(n);
        NotificationManager m = manager();
        if (m == null || !m.areNotificationsEnabled()) return Result.notShown(requested, "notifications_off");
        String channel = "heads-up".equals(requested) ? ALERTS : PASSIVE;
        NotificationChannel ch = m.getNotificationChannel(channel);
        if (ch != null && ch.getImportance() == NotificationManager.IMPORTANCE_NONE) {
            return Result.notShown(requested, "notifications_off");
        }
        JSONObject p = n.optJSONObject("presentation");
        if (p == null) p = new JSONObject();
        String id = n.optString("id");
        String title = clip(n.optString("title", ""), 120);
        String body = clip(n.optString("body", ""), 1000);
        int icon = context.getResources().getIdentifier(ICON, "drawable", context.getPackageName());
        Bundle extras = new Bundle();
        extras.putString(EXTRA_ID, id);
        Notification.Builder b = new Notification.Builder(context, channel)
                .setSmallIcon(icon != 0 ? icon : android.R.drawable.ic_dialog_info)
                .setContentTitle(title)
                .setContentText(body)
                .setStyle(new Notification.BigTextStyle().bigText(body))
                .setAutoCancel(true)
                .setOnlyAlertOnce(p.optBoolean("alertOnce", false))
                .addExtras(extras);
        long ttl = p.optLong("ttlSeconds", 0);
        if (ttl > 0) b.setTimeoutAfter(ttl * 1000L);
        String group = p.optString("group", "");
        if (!group.isEmpty() && !"null".equals(group)) b.setGroup(group);
        Intent tap = tapIntent(p.optString("deepLink", ""));
        if (tap != null) {
            b.setContentIntent(PendingIntent.getActivity(context, id.hashCode(), tap,
                    PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT));
        }
        m.notify(androidTag(id, p.optString("tag", "")), ANDROID_ID, b.build());
        return new Result(true, requested, requested, null);
    }

    @Override public void cancel(String id) {
        NotificationManager m = manager();
        if (m == null) return;
        for (StatusBarNotification s : m.getActiveNotifications()) {
            if (id.equals(s.getNotification().extras.getString(EXTRA_ID))) m.cancel(s.getTag(), s.getId());
        }
    }

    @Override public void dismiss(String tag) {
        NotificationManager m = manager();
        if (m != null) m.cancel(androidTag("", tag), ANDROID_ID);
    }

    /** One card per tag; a push without a tag is its own card. */
    static String androidTag(String id, String tag) {
        return tag != null && !tag.isEmpty() && !"null".equals(tag) ? "push-tag:" + tag : "push-id:" + id;
    }

    /** A page of the site through the link activity, with this install's key; null: open the app. */
    private Intent tapIntent(String deepLink) {
        if (deepLink != null && deepLink.startsWith("/") && !deepLink.startsWith("//")) {
            try {
                String link = "daylight://open?path=" + URLEncoder.encode(deepLink, "UTF-8");
                String key = installKey.get();
                if (key != null && !key.isEmpty()) link += "#k=" + key;
                return new Intent(Intent.ACTION_VIEW, Uri.parse(link)).setPackage(context.getPackageName());
            } catch (Exception unencodable) {
                // Falls through to opening the app.
            }
        }
        return context.getPackageManager().getLaunchIntentForPackage(context.getPackageName());
    }

    private static String clip(String s, int max) {
        return s.length() > max ? s.substring(0, max) : s;
    }
}
