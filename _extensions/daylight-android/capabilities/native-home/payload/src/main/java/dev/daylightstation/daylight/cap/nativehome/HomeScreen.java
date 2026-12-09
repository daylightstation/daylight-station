package dev.daylightstation.daylight.cap.nativehome;

import android.app.Activity;
import android.view.Gravity;
import android.view.View;
import android.widget.LinearLayout;
import android.widget.TextClock;
import android.widget.TextView;

import dev.daylightstation.daylight.api.HomeController;
import dev.daylightstation.daylight.api.HomeHost;
import dev.daylightstation.daylight.shellkit.DaylightTheme;
import dev.daylightstation.daylight.shellkit.Space;

/**
 * The locked home: the time, the date and one status line, centred, in the design
 * system's tokens. Nothing on it can be tapped: a locked tablet offers nothing until a
 * parent starts a session or casts to it.
 */
final class HomeScreen implements HomeController {
    interface Status { String line(); }

    private final Status status;
    /** Main thread only. */
    private TextView line;

    HomeScreen(Status status) { this.status = status; }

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
        refresh();
        return column;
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
