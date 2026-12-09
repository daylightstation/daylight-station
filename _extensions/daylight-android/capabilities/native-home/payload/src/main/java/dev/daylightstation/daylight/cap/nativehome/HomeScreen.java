package dev.daylightstation.daylight.cap.nativehome;

import android.app.Activity;
import android.content.res.ColorStateList;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Outline;
import android.os.Handler;
import android.os.Looper;
import android.view.Gravity;
import android.view.View;
import android.view.ViewOutlineProvider;
import android.widget.FrameLayout;
import android.widget.ImageButton;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextClock;
import android.widget.TextView;

import dev.daylightstation.daylight.api.HomeController;
import dev.daylightstation.daylight.api.HomeHost;
import dev.daylightstation.daylight.shellkit.DaylightTheme;
import dev.daylightstation.daylight.shellkit.Space;
import dev.daylightstation.daylight.shellkit.UiTelemetry;

/**
 * The locked home: the time, the date and one status line, centred, in the design
 * system's tokens. The one thing on it that can be tapped is Screen off, a small icon in
 * the top corner: a locked tablet offers nothing else until a parent starts a session or
 * casts to it. Screen on is the power button or home's screen-power call.
 *
 * Below the date, a row of small rounded photo panels (home.panels), one per saved query,
 * view only. One panel changes every 15 s, in turn (PanelPlan), with a soft crossfade and
 * no pan or zoom. Photos come from the disk cache (PhotoCache) and are decoded at panel
 * size, off the main thread, as RGB_565. Nothing runs while the home is paused (the
 * screen off, a cast or a session in front).
 */
final class HomeScreen implements HomeController {
    interface Status { String line(); }

    /** The photo panels' source: how many, and each panel's next photo (a file path, or null). */
    interface Panels {
        int count();
        String next(int panel);
    }

    static final int FADE_MS = 1500;
    static final int PANEL_MAX_DP = 180;

    private final Status status;
    private final Runnable screenOff;
    private final Panels panels;
    private final Handler ui = new Handler(Looper.getMainLooper());
    private final java.util.concurrent.ExecutorService decoder = java.util.concurrent.Executors.newSingleThreadExecutor(r -> {
        Thread t = new Thread(r, "home-panels-decode");
        t.setDaemon(true);
        return t;
    });
    /** Main thread only. The panel row and each panel's two layers (back, front). */
    private LinearLayout row;
    private ImageView[][] layers = new ImageView[0][];
    private int panelPx;
    private boolean running;
    private final Runnable turn = new Runnable() {
        @Override public void run() {
            if (!running) return;
            int n = layers.length;
            if (n > 0) show(PanelPlan.turn(System.currentTimeMillis(), n), true);
            fillEmpty();
            ui.postDelayed(this, PanelPlan.untilNextTurn(System.currentTimeMillis()));
        }
    };
    /** Main thread only. */
    private TextView line;

    HomeScreen(Status status, Runnable screenOff, Panels panels) {
        this.status = status;
        this.screenOff = screenOff;
        this.panels = panels;
    }

    @Override public Object createView(HomeHost host) {
        Activity a = (Activity) host.activity();
        DaylightTheme theme = DaylightTheme.of(a);
        LinearLayout column = new LinearLayout(a);
        column.setOrientation(LinearLayout.VERTICAL);
        column.setGravity(Gravity.CENTER);
        column.setBackgroundColor(theme.background);
        column.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_YES);

        TextClock time = new TextClock(a);
        time.setFormat12Hour("h:mm");
        time.setFormat24Hour("H:mm");
        theme.style(time, DaylightTheme.Type.NUMERAL, theme.ink, true);
        time.setGravity(Gravity.CENTER);
        column.addView(time);

        TextClock date = new TextClock(a);
        date.setFormat12Hour("EEEE, MMMM d");
        date.setFormat24Hour("EEEE, d MMMM");
        theme.style(date, DaylightTheme.Type.TITLE, theme.ink, false);
        date.setGravity(Gravity.CENTER);
        date.setPadding(0, Space.px(a, Space.S), 0, 0);
        column.addView(date);

        line = theme.text(a, "", DaylightTheme.Type.BODY, theme.inkMuted, false);
        line.setGravity(Gravity.CENTER);
        line.setPadding(0, Space.px(a, Space.XL), 0, 0);
        column.addView(line);

        android.util.DisplayMetrics m = a.getResources().getDisplayMetrics();
        int shorter = Math.min(m.widthPixels, m.heightPixels);
        panelPx = Math.min(Space.px(a, PANEL_MAX_DP), (shorter - 2 * Space.px(a, Space.XXL) - 3 * Space.px(a, Space.L)) / 4);
        row = new LinearLayout(a);
        row.setOrientation(LinearLayout.HORIZONTAL);
        row.setGravity(Gravity.CENTER);
        row.setPadding(0, Space.px(a, Space.XXL), 0, 0);
        column.addView(row);
        buildPanels(a, theme);
        FrameLayout frame = new FrameLayout(a);
        frame.setBackgroundColor(theme.background);
        frame.addView(column, new FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));

        ImageButton off = new ImageButton(a);
        off.setImageResource(dev.daylightstation.daylight.shellkit.R.drawable.daylight_ic_power);
        off.setImageTintList(ColorStateList.valueOf(theme.inkMuted));
        off.setBackground(theme.pressable(DaylightTheme.round(0x00000000, Space.px(a, Space.XL))));
        off.setScaleType(ImageView.ScaleType.CENTER);
        off.setContentDescription("Screen off");
        off.setTooltipText("Screen off");
        UiTelemetry.tag(off, "home.screen_off");
        off.setOnClickListener(v -> screenOff.run());
        int size = Space.px(a, 48);
        FrameLayout.LayoutParams corner = new FrameLayout.LayoutParams(size, size, Gravity.TOP | Gravity.END);
        corner.setMargins(0, Space.px(a, Space.L), Space.px(a, Space.L), 0);
        frame.addView(off, corner);
        refresh();
        return frame;
    }

    /** Main thread. */
    void refresh() {
        TextView v = line;
        if (v == null) return;
        String s = status.line();
        v.setText(s == null ? "" : s);
        v.setVisibility(s == null || s.isEmpty() ? View.GONE : View.VISIBLE);
    }

    /** The panel list changed (home.panels): rebuild the row. Main thread. */
    void panelsChanged() {
        if (row == null) return;
        Activity a = (Activity) row.getContext();
        buildPanels(a, DaylightTheme.of(a));
        if (running) fillAll();
    }

    private void buildPanels(Activity a, DaylightTheme theme) {
        row.removeAllViews();
        int n = Math.max(0, panels.count());
        layers = new ImageView[n][];
        final float radius = theme.radius(DaylightTheme.Radius.MEDIUM);
        for (int i = 0; i < n; i++) {
            FrameLayout panel = new FrameLayout(a);
            panel.setBackground(DaylightTheme.round(theme.surfaceVariant, radius));
            panel.setOutlineProvider(new ViewOutlineProvider() {
                @Override public void getOutline(View v, Outline o) { o.setRoundRect(0, 0, v.getWidth(), v.getHeight(), radius); }
            });
            panel.setClipToOutline(true);
            panel.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS);
            ImageView back = layer(a), front = layer(a);
            front.setAlpha(0f);
            panel.addView(back);
            panel.addView(front);
            layers[i] = new ImageView[] { back, front };
            LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(panelPx, panelPx);
            if (i > 0) lp.leftMargin = Space.px(a, Space.L);
            row.addView(panel, lp);
        }
        row.setVisibility(n == 0 ? View.GONE : View.VISIBLE);
    }

    private static ImageView layer(Activity a) {
        ImageView v = new ImageView(a);
        v.setScaleType(ImageView.ScaleType.CENTER_CROP);
        v.setLayoutParams(new FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        return v;
    }

    private void fillAll() { for (int i = 0; i < layers.length; i++) show(i, false); }

    /** Show a photo at once in every panel that has none (its first batch just arrived). Main thread. */
    void fillEmpty() {
        if (!running) return;
        for (int i = 0; i < layers.length; i++) if (layers[i][0].getDrawable() == null) show(i, false);
    }

    /** Decode panel i's next photo off the main thread, then show it (crossfaded when fade). */
    private void show(final int i, final boolean fade) {
        final ImageView[][] at = layers;
        final int size = panelPx;
        decoder.execute(() -> {
            String path;
            try { path = panels.next(i); } catch (RuntimeException e) { return; }
            final Bitmap b = path == null ? null : decode(path, size);
            if (b == null) return;
            ui.post(() -> {
                if (at != layers || i >= at.length) return;
                ImageView back = at[i][0], front = at[i][1];
                if (!fade || back.getDrawable() == null) {
                    back.setImageBitmap(b);
                    return;
                }
                front.animate().cancel();
                front.setImageBitmap(b);
                front.setAlpha(0f);
                front.animate().alpha(1f).setDuration(FADE_MS).withEndAction(() -> {
                    back.setImageBitmap(b);
                    front.setAlpha(0f);
                    front.setImageDrawable(null);
                }).start();
            });
        });
    }

    /** A photo decoded at about panel size (the smallest power-of-two step not under it), RGB_565. */
    static Bitmap decode(String path, int size) {
        try {
            BitmapFactory.Options bounds = new BitmapFactory.Options();
            bounds.inJustDecodeBounds = true;
            BitmapFactory.decodeFile(path, bounds);
            if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return null;
            BitmapFactory.Options o = new BitmapFactory.Options();
            o.inSampleSize = sampleSize(bounds.outWidth, bounds.outHeight, size);
            o.inPreferredConfig = Bitmap.Config.RGB_565;
            return BitmapFactory.decodeFile(path, o);
        } catch (RuntimeException | OutOfMemoryError e) {
            return null;
        }
    }

    static int sampleSize(int w, int h, int size) {
        int s = 1;
        while (size > 0 && w / (s * 2) >= size && h / (s * 2) >= size) s *= 2;
        return s;
    }

    /** The capability stopped: no more decoding. */
    void close() { decoder.shutdownNow(); }

    @Override public void onDetached() {
        running = false;
        ui.removeCallbacks(turn);
        line = null;
        row = null;
        layers = new ImageView[0][];
    }

    @Override public void onResumed() {
        refresh();
        if (running) return;
        running = true;
        fillAll();
        ui.postDelayed(turn, PanelPlan.untilNextTurn(System.currentTimeMillis()));
    }

    @Override public void onPaused() {
        running = false;
        ui.removeCallbacks(turn);
    }
}
