package dev.daylightstation.daylight.cap.mediaservice.shell;

import android.app.Activity;
import android.view.Gravity;
import android.view.View;
import android.widget.LinearLayout;
import android.widget.TextView;

import dev.daylightstation.daylight.shellkit.BottomSheet;
import dev.daylightstation.daylight.shellkit.DaylightTheme;
import dev.daylightstation.daylight.shellkit.DaylightTheme.Type;
import dev.daylightstation.daylight.shellkit.NotchSlider;

import java.util.function.Consumer;

/**
 * The one speed control (phone 376): the notched slider of SpeedSteps' presets (1×, 1.25×, 1.5×, 1.75×, 2×) and one
 * value label beside it. The value is said once: by the thumb and that label (a rate between notches puts the thumb
 * on the nearest and the label says its own value). Used by the playback options sheet's Speed row and, in
 * {@link #sheet}, by Now playing's speed slot and a book page's Speed action, with one scope line under it from the
 * lexicon ({@link SpeedSteps#scopeLine}). There is no other speed control.
 */
final class SpeedControl {
    final LinearLayout view;
    private final DaylightTheme t;
    private final NotchSlider slider;
    private final TextView value;
    /** "1×" … "2×" under the notches (NotchCaptions), the current one in the accent. */
    private final dev.daylightstation.daylight.shellkit.NotchCaptions captions;
    private float rate;

    SpeedControl(Activity a, DaylightTheme t, float rate, Consumer<Float> apply) {
        this.t = t;
        this.rate = LongForm.clampSpeed(rate);
        float d = a.getResources().getDisplayMetrics().density;
        view = new LinearLayout(a);
        view.setOrientation(LinearLayout.VERTICAL);
        LinearLayout row = new LinearLayout(a);
        row.setOrientation(LinearLayout.HORIZONTAL);
        row.setGravity(Gravity.CENTER_VERTICAL);
        slider = new NotchSlider(a);
        value = t.text(a, "", Type.BODY, t.ink, false);
        value.setTextSize(android.util.TypedValue.COMPLEX_UNIT_SP, ItemPage.SECONDARY_SP);
        value.setGravity(Gravity.CENTER_VERTICAL | Gravity.END);
        value.setSingleLine(true);
        value.setFontFeatureSettings("tnum");
        value.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
        slider.notches(HowSheet.SPEEDS.length, HowSheet.speedNotch(this.rate))
                .spoken(i -> HowSheet.speedSpoken(i == HowSheet.speedNotch(this.rate) ? this.rate : HowSheet.SPEEDS[i]))
                .onPick(i -> {
                    this.rate = HowSheet.SPEEDS[i];
                    draw();
                    apply.accept(this.rate);
                });
        dev.daylightstation.daylight.shellkit.UiTelemetry.tag(slider, "speed.slider");
        row.addView(slider, new LinearLayout.LayoutParams(0, Math.round(48 * d), 1f));
        row.addView(value, new LinearLayout.LayoutParams(Math.round(VALUE_DP * d), Math.round(48 * d)));
        view.addView(row, new LinearLayout.LayoutParams(-1, -2));
        // The captions run under the slider alone (the value label's column is left empty), so each sits on its notch.
        captions = new dev.daylightstation.daylight.shellkit.NotchCaptions(a, t).labels(captionWords());
        LinearLayout.LayoutParams capLp = new LinearLayout.LayoutParams(-1, -2);
        capLp.setMarginEnd(Math.round(VALUE_DP * d));
        view.addView(captions, capLp);
        draw();
    }

    /** Each notch's caption: its preset as the value label says it ("1×", "1.25×", … "2×"). */
    static String[] captionWords() {
        String[] out = new String[HowSheet.SPEEDS.length];
        for (int i = 0; i < out.length; i++) out[i] = HowSheet.speedValue(HowSheet.SPEEDS[i]);
        return out;
    }

    /** The value label's width: "1.75×" at 15 sp with room. */
    static final int VALUE_DP = 64;

    /** The rate changed elsewhere (another player, home's answer): the thumb and the label follow, nothing applied. */
    void show(float r) {
        rate = LongForm.clampSpeed(r);
        draw();
    }

    float rate() { return rate; }

    private void draw() {
        value.setText(HowSheet.speedValue(rate));
        boolean marked = HowSheet.speedMarked(rate);
        value.setTextColor(marked ? t.primary : t.ink);
        value.setTypeface(t.face(marked));
        slider.show(HowSheet.speedNotch(rate));
        if (captions != null) captions.current(HowSheet.speedNotch(rate));
    }

    /** The control in a compact sheet over {@code anchor}: "Speed", the control, and the scope line ("" for none). */
    static Sheet sheet(Activity a, View anchor, float rate, String scopeLine, Consumer<Float> apply) {
        return new Sheet(a, anchor, rate, scopeLine, apply);
    }

    static final class Sheet {
        private final BottomSheet sheet;
        final SpeedControl control;

        private Sheet(Activity a, View anchor, float rate, String scopeLine, Consumer<Float> apply) {
            sheet = new BottomSheet(a);
            if (anchor != null) sheet.anchorAbove(anchor);
            DaylightTheme t = sheet.theme();
            float d = a.getResources().getDisplayMetrics().density;
            LinearLayout body = sheet.body();
            body.setPadding(Math.round(16 * d), 0, Math.round(16 * d), Math.round(8 * d));
            TextView heading = t.text(a, "Speed", Type.TITLE, t.ink, true);
            heading.setAccessibilityHeading(true);
            heading.setMinHeight(Math.round(HowSheet.TITLE_DP * d));
            heading.setGravity(Gravity.CENTER_VERTICAL);
            body.addView(heading, new LinearLayout.LayoutParams(-1, -2));
            control = new SpeedControl(a, t, rate, apply);
            body.addView(control.view, new LinearLayout.LayoutParams(-1, -2));
            if (scopeLine != null && !scopeLine.isEmpty()) {
                TextView scope = t.text(a, scopeLine, Type.CAPTION, t.inkMuted, false);
                scope.setPadding(0, Math.round(4 * d), 0, Math.round(4 * d));
                body.addView(scope, new LinearLayout.LayoutParams(-1, -2));
            }
            sheet.show();
        }

        void dismiss() { sheet.dismiss(); }

        /** Runs when the sheet closes (a page redraws its Speed label then, not on every step). */
        Sheet onClose(Runnable r) { sheet.onDismiss(r); return this; }
    }
}
