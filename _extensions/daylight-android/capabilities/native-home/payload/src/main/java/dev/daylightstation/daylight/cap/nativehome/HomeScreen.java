package dev.daylightstation.daylight.cap.nativehome;

import android.app.Activity;
import android.content.res.ColorStateList;
import android.view.Gravity;
import android.view.View;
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
 */
final class HomeScreen implements HomeController {
    interface Status { String line(); }

    private final Status status;
    private final Runnable screenOff;
    /** Main thread only. */
    private TextView line;

    HomeScreen(Status status, Runnable screenOff) {
        this.status = status;
        this.screenOff = screenOff;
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

    @Override public void onDetached() { line = null; }

    @Override public void onResumed() { refresh(); }

    @Override public void onPaused() { }
}
