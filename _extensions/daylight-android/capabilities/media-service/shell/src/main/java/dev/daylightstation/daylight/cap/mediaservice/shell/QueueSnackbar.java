package dev.daylightstation.daylight.cap.mediaservice.shell;

import android.app.Activity;
import android.os.Handler;
import android.os.Looper;
import android.text.TextUtils;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;

import dev.daylightstation.daylight.shellkit.DaylightTheme;
import dev.daylightstation.daylight.shellkit.DaylightTheme.Type;
import dev.daylightstation.daylight.shellkit.UiTelemetry;

/**
 * One line at the bottom naming where a queue verb put the item, with Undo for 6 s
 * (spec §2); Now playing also says an automatic quality step with it (Keep 720p). Drawn in the tap's own frame, so it is up in well under 100 ms. One at a
 * time per screen: a new one replaces the last.
 */
final class QueueSnackbar {
    static final long SHOW_MS = 6_000;
    private static final Handler MAIN = new Handler(Looper.getMainLooper());

    private QueueSnackbar() { }

    /**
     * A screen whose own controls sit at the bottom (Now playing's transport): it says how much of the bottom
     * of its content the bar must keep clear, in px, so the bar sits above them, never on them (2026-12-07:
     * the bar covered the transport for 6 s and a swipe there hit Undo).
     */
    interface Anchor { int snackbarClearance(); }

    /** Whether a touch from down to up moved far enough to be a swipe, not a tap ({@code slop}: the touch slop). */
    static boolean swiped(float downX, float downY, float upX, float upY, int slop) {
        return Math.abs(upX - downX) >= slop || Math.abs(upY - downY) >= slop;
    }

    // The touch listener only watches for a swipe and never consumes the touch: a tap still clicks (performClick).
    @android.annotation.SuppressLint("ClickableViewAccessibility")
    static void show(Activity activity, String text, Runnable undo) { show(activity, text, "Undo", "queue.undo", undo); }

    /** The same bar with another action ({@code label}, telemetry {@code tag}): Now playing's "Keep 720p" after a step down. */
    @android.annotation.SuppressLint("ClickableViewAccessibility")
    static void show(Activity activity, String text, String label, String tag, Runnable undo) {
        if (activity == null || activity.isFinishing()) return;
        ViewGroup root = activity.findViewById(android.R.id.content);
        if (!(root instanceof FrameLayout)) return;
        View old = root.findViewWithTag(QueueSnackbar.class);
        if (old != null) root.removeView(old);
        DaylightTheme t = DaylightTheme.of(activity);
        float d = activity.getResources().getDisplayMetrics().density;
        LinearLayout bar = new LinearLayout(activity);
        bar.setTag(QueueSnackbar.class);
        bar.setGravity(Gravity.CENTER_VERTICAL);
        bar.setBackground(t.round(t.dark ? t.surfaceVariant : t.ink, DaylightTheme.Radius.SMALL));
        bar.setElevation(6 * d);
        bar.setPadding((int) (16 * d), (int) (6 * d), (int) (8 * d), (int) (6 * d));
        bar.setMinimumHeight((int) (48 * d));
        TextView words = t.text(activity, text, Type.BODY, t.dark ? t.ink : t.background, false);
        words.setMaxLines(2);
        words.setEllipsize(TextUtils.TruncateAt.END);
        bar.addView(words, new LinearLayout.LayoutParams(0, -2, 1));
        Runnable remove = () -> { if (bar.getParent() == root) root.removeView(bar); };
        if (undo != null) {
            TextView action = t.text(activity, label, Type.LABEL, t.dark ? t.ink : t.background, true);
            action.setPadding((int) (12 * d), (int) (12 * d), (int) (12 * d), (int) (12 * d));
            action.setBackground(t.pressable(null));
            action.setContentDescription(label);
            UiTelemetry.tag(action, tag);
            // Only a tap undoes: a swipe that starts or ends on the bar (the owner aiming at the controls) does not.
            final int slop = android.view.ViewConfiguration.get(activity).getScaledTouchSlop();
            final float[] down = new float[2];
            final boolean[] moved = { false };
            action.setOnTouchListener((v, e) -> {
                if (e.getActionMasked() == android.view.MotionEvent.ACTION_DOWN) { down[0] = e.getRawX(); down[1] = e.getRawY(); moved[0] = false; }
                else if (!moved[0] && swiped(down[0], down[1], e.getRawX(), e.getRawY(), slop)) moved[0] = true;
                return false;
            });
            action.setOnClickListener(v -> {
                if (moved[0]) return;
                remove.run();
                undo.run();
            });
            bar.addView(action);
        }
        FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(-1, -2, Gravity.BOTTOM);
        int side = (int) (16 * d);
        int bottom = (int) (24 * d);
        if (activity instanceof Anchor) bottom = Math.max(bottom, ((Anchor) activity).snackbarClearance() + (int) (8 * d));
        lp.setMargins(side, 0, side, bottom);
        root.addView(bar, lp);
        bar.setAlpha(0f);
        bar.setTranslationY(16 * d);
        bar.animate().alpha(1f).translationY(0).setDuration(120).start();
        MAIN.postDelayed(() -> {
            if (bar.getParent() != root) return;
            bar.animate().alpha(0f).setDuration(150).withEndAction(remove).start();
        }, SHOW_MS);
    }
}
