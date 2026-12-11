package dev.daylightstation.daylight.shellkit;

import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.os.Bundle;
import android.view.HapticFeedbackConstants;
import android.view.KeyEvent;
import android.view.MotionEvent;
import android.view.View;
import android.view.accessibility.AccessibilityEvent;
import android.view.accessibility.AccessibilityNodeInfo;

/**
 * A slider that stops only on its notches (phone 370: the playback options' speed and quality). 48 dp tall, the
 * whole height takes touches; a drag or a tap lands on the nearest notch, with a haptic tick per notch passed.
 * TalkBack reads it as an adjustable control and speaks the value ({@link #spoken}): swipe up or down moves one notch.
 *
 * <p>Disabled it is dimmed and ignores drags, but a tap still reaches {@link Listener#tappedWhileOff} (the quality
 * slider turns Auto off and takes the tapped notch).
 */
public final class NotchSlider extends View {
    /** The mapping between notches and the track. Pure. */
    public static final class Rules {
        private Rules() { }

        /** Notch {@code i} of {@code count}'s x on a view {@code width} wide, {@code inset} kept at each end. */
        public static int xOf(int i, int count, int width, int inset) {
            if (count <= 1) return width / 2;
            int track = width - 2 * inset;
            return inset + Math.round(track * (float) i / (count - 1));
        }

        /** The notch nearest {@code x}; -1 with no notches. */
        public static int indexAt(float x, int count, int width, int inset) {
            if (count <= 0) return -1;
            if (count == 1) return 0;
            float track = width - 2 * inset;
            float at = (x - inset) / track * (count - 1);
            return Math.max(0, Math.min(count - 1, Math.round(at)));
        }

        /** One notch from {@code index} in {@code direction}, within the ends. */
        public static int step(int index, int direction, int count) {
            if (count <= 0) return 0;
            return Math.max(0, Math.min(count - 1, index + direction));
        }
    }

    public interface Listener {
        /** The thumb settled on {@code index} by a drag, a tap or an adjust. */
        void picked(int index);

        /** A tap on the slider while it is disabled. */
        default void tappedWhileOff(int index) { }
    }

    /** What TalkBack says for a notch: "Speed, 2 times". */
    public interface Spoken {
        String of(int index);
    }

    private final float density;
    private final Paint track = new Paint(Paint.ANTI_ALIAS_FLAG), fill = new Paint(Paint.ANTI_ALIAS_FLAG),
            notch = new Paint(Paint.ANTI_ALIAS_FLAG), thumb = new Paint(Paint.ANTI_ALIAS_FLAG);
    private int count, index;
    private Listener listener;
    private Spoken spoken = i -> String.valueOf(i);
    private boolean dragging;

    public NotchSlider(Context context) {
        super(context);
        density = context.getResources().getDisplayMetrics().density;
        DaylightTheme t = DaylightTheme.of(context);
        track.setColor(t.track);
        fill.setColor(t.primary);
        notch.setColor(t.inkMuted);
        thumb.setColor(t.primary);
        setFocusable(true);
        setClickable(true);
        setMinimumHeight(dp(48));
    }

    private int dp(float v) { return Math.round(v * density); }
    /** The track's inset at each end: the first and last notch sit this far in (NotchCaptions lines up with it). */
    public static final int INSET_DP = 12;

    private int inset() { return dp(INSET_DP); }

    public NotchSlider notches(int count, int index) {
        this.count = Math.max(0, count);
        this.index = count == 0 ? 0 : Math.max(0, Math.min(count - 1, index));
        invalidate();
        announceValue();
        return this;
    }

    public NotchSlider onPick(Listener l) { listener = l; return this; }
    public NotchSlider spoken(Spoken s) { spoken = s; announceValue(); return this; }
    public int index() { return index; }
    public int count() { return count; }

    /** Moves the thumb without telling the listener (Auto's live resolution). */
    public void show(int i) {
        if (count == 0 || i < 0) return;
        index = Math.min(count - 1, i);
        invalidate();
        announceValue();
    }

    @Override public void setEnabled(boolean enabled) {
        super.setEnabled(enabled);
        setAlpha(enabled ? 1f : 0.38f);
        announceValue();
    }

    private void announceValue() { setStateDescription(count == 0 ? "" : spoken.of(index)); }

    @Override protected void onMeasure(int w, int h) {
        setMeasuredDimension(getDefaultSize(getSuggestedMinimumWidth(), w), resolveSize(dp(48), h));
    }

    @Override protected void onDraw(Canvas c) {
        if (count == 0) return;
        int w = getWidth(), cy = getHeight() / 2, in = inset();
        float half = dp(2);
        c.drawRoundRect(in, cy - half, w - in, cy + half, half, half, track);
        int tx = Rules.xOf(index, count, w, in);
        c.drawRoundRect(in, cy - half, tx, cy + half, half, half, fill);
        for (int i = 0; i < count; i++) c.drawCircle(Rules.xOf(i, count, w, in), cy, dp(2.5f), notch);
        c.drawCircle(tx, cy, dp(dragging ? 11 : 9), thumb);
    }

    @Override public boolean onTouchEvent(MotionEvent e) {
        if (count == 0) return false;
        int at = Rules.indexAt(e.getX(), count, getWidth(), inset());
        if (!isEnabled()) {
            if (e.getActionMasked() == MotionEvent.ACTION_UP && listener != null) listener.tappedWhileOff(at);
            return true;
        }
        switch (e.getActionMasked()) {
            case MotionEvent.ACTION_DOWN:
                dragging = true;
                getParent().requestDisallowInterceptTouchEvent(true);
                move(at, false);
                return true;
            case MotionEvent.ACTION_MOVE:
                move(at, false);
                return true;
            case MotionEvent.ACTION_UP:
                dragging = false;
                move(at, true);
                return true;
            case MotionEvent.ACTION_CANCEL:
                dragging = false;
                invalidate();
                return true;
            default:
                return true;
        }
    }

    private void move(int to, boolean settle) {
        if (to != index) {
            index = to;
            performHapticFeedback(HapticFeedbackConstants.CLOCK_TICK);
            announceValue();
            invalidate();
        } else if (settle) {
            invalidate();
        }
        if (settle && listener != null) listener.picked(index);
    }

    @Override public boolean onKeyDown(int keyCode, KeyEvent event) {
        if (isEnabled() && (keyCode == KeyEvent.KEYCODE_DPAD_LEFT || keyCode == KeyEvent.KEYCODE_DPAD_RIGHT)) {
            return adjust(keyCode == KeyEvent.KEYCODE_DPAD_RIGHT ? 1 : -1);
        }
        return super.onKeyDown(keyCode, event);
    }

    private boolean adjust(int direction) {
        int to = Rules.step(index, direction, count);
        if (to == index) return false;
        move(to, true);
        sendAccessibilityEvent(AccessibilityEvent.TYPE_VIEW_SELECTED);
        return true;
    }

    @Override public CharSequence getAccessibilityClassName() { return android.widget.SeekBar.class.getName(); }

    @Override public void onInitializeAccessibilityNodeInfo(AccessibilityNodeInfo info) {
        super.onInitializeAccessibilityNodeInfo(info);
        if (count == 0) return;
        info.setRangeInfo(AccessibilityNodeInfo.RangeInfo.obtain(AccessibilityNodeInfo.RangeInfo.RANGE_TYPE_INT, 0, count - 1, index));
        if (isEnabled() && index > 0) info.addAction(AccessibilityNodeInfo.AccessibilityAction.ACTION_SCROLL_BACKWARD);
        if (isEnabled() && index < count - 1) info.addAction(AccessibilityNodeInfo.AccessibilityAction.ACTION_SCROLL_FORWARD);
    }

    @Override public boolean performAccessibilityAction(int action, Bundle args) {
        if (action == AccessibilityNodeInfo.ACTION_SCROLL_FORWARD) return adjust(1);
        if (action == AccessibilityNodeInfo.ACTION_SCROLL_BACKWARD) return adjust(-1);
        return super.performAccessibilityAction(action, args);
    }
}
