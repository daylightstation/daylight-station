package dev.daylightstation.daylight.shellkit;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.res.ColorStateList;
import android.os.Handler;
import android.os.Looper;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.FrameLayout;
import android.widget.TextView;

import java.lang.ref.WeakReference;

/**
 * The Lock control on every one of this app's screens while a locked tablet is open: for an
 * adult the parent code let in, or for a child's timed session. One pill at the screen's
 * bottom start, over whatever the screen draws. A tap locks (an adult) or, after a check,
 * ends the child's time and locks. Back never does either. The native home draws its own and
 * is left out ({@link #skip}).
 *
 * <p>The payload says what it is with {@link #show} and takes it away with {@link #hide}.
 * UiTelemetry's lifecycle hook puts it on each screen as it comes to the front.
 */
public final class LockChip {
    private LockChip() { }

    /** What the pill says and does. */
    public static final class Mode {
        final String label, confirm;
        final Runnable tap;

        /** {@code confirm}: a question asked before the tap counts, or null to act at once. */
        public Mode(String label, String confirm, Runnable tap) {
            this.label = label;
            this.confirm = confirm;
            this.tap = tap;
        }
    }

    private static final Handler MAIN = new Handler(Looper.getMainLooper());
    private static final String TAG = "daylight-lock-chip";
    private static volatile Mode mode;
    private static volatile String skip = "";
    private static WeakReference<Activity> front = new WeakReference<>(null);

    /** An Activity that draws its own Lock control (the native home). */
    public static void skip(String activityClass) { skip = activityClass == null ? "" : activityClass; }

    public static void show(Mode m) {
        mode = m;
        MAIN.post(() -> place(front.get()));
    }

    public static void hide() {
        mode = null;
        MAIN.post(() -> place(front.get()));
    }

    /** Main thread: this Activity came to the front. */
    static void resumed(Activity a) {
        front = new WeakReference<>(a);
        place(a);
    }

    private static void place(Activity a) {
        if (a == null || a.isFinishing() || a.getWindow() == null) return;
        View decor = a.getWindow().getDecorView();
        if (!(decor instanceof ViewGroup)) return;
        ViewGroup root = (ViewGroup) decor;
        View old = root.findViewWithTag(TAG);
        Mode m = mode;
        if (m == null || a.getClass().getName().equals(skip)) {
            if (old != null) root.removeView(old);
            return;
        }
        TextView pill = old instanceof TextView ? (TextView) old : build(a, root);
        pill.setText(m.label);
        pill.setContentDescription(m.label);
        pill.setOnClickListener(v -> tap(a, m));
        pill.bringToFront();
    }

    private static TextView build(Activity a, ViewGroup root) {
        DaylightTheme t = DaylightTheme.of(a);
        TextView pill = t.text(a, "", DaylightTheme.Type.LABEL, t.onPrimary, true);
        pill.setTag(TAG);
        pill.setGravity(Gravity.CENTER_VERTICAL);
        int ph = Space.px(a, Space.L);
        pill.setPadding(ph, 0, ph, 0);
        pill.setMinHeight(Space.px(a, 48));
        pill.setBackground(t.pressable(DaylightTheme.round(t.primary, Space.px(a, 24))));
        pill.setElevation(Space.px(a, 8));
        pill.setCompoundDrawablesRelativeWithIntrinsicBounds(R.drawable.daylight_ic_lock, 0, 0, 0);
        pill.setCompoundDrawableTintList(ColorStateList.valueOf(t.onPrimary));
        pill.setCompoundDrawablePadding(Space.px(a, Space.S));
        UiTelemetry.tag(pill, "lock.chip");
        FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT,
                Gravity.BOTTOM | Gravity.START);
        int m = Space.px(a, Space.L);
        lp.setMargins(m, m, m, m + navigationBar(a));
        root.addView(pill, lp);
        return pill;
    }

    private static int navigationBar(Activity a) {
        int id = a.getResources().getIdentifier("navigation_bar_height", "dimen", "android");
        return id > 0 ? a.getResources().getDimensionPixelSize(id) : 0;
    }

    private static void tap(Activity a, Mode m) {
        if (m.confirm == null) { m.tap.run(); return; }
        new AlertDialog.Builder(a)
                .setMessage(m.confirm)
                .setPositiveButton(m.label, (d, w) -> m.tap.run())
                .setNegativeButton("Not yet", null)
                .show();
    }
}
