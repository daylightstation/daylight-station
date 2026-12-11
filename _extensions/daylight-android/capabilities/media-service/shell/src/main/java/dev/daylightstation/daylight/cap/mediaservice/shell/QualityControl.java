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

import java.util.List;
import java.util.function.Consumer;

/**
 * The one quality control (phone 376; HowSheet.Quality's rules): the Auto switch over a notched slider of the item's
 * fixed resolutions, then an Audio only switch when the item offers it. Used by the playback options sheet and, in
 * {@link #sheet}, by Now playing's Quality (its chip, badge and ⋮ row). A change is saved at once ({@code save}, the
 * stored id: "auto", "720", "audio"). There is no other quality control.
 */
final class QualityControl {
    /** The Auto row and the slider row (2 × 48 dp); null when the item offers no fixed resolution. */
    final View box;
    /** The Audio only row (48 dp), or null when the item does not offer it. */
    final View audioRow;

    private final Activity a;
    private final DaylightTheme t;
    private final float d;

    QualityControl(Activity a, DaylightTheme t, List<String> offered, String stored, String live, Consumer<String> save) {
        this.a = a;
        this.t = t;
        d = a.getResources().getDisplayMetrics().density;
        List<String> notches = HowSheet.qualityNotches(offered);
        HowSheet.Quality q = HowSheet.Quality.from(stored);
        String playing = live == null ? "" : live;
        if (notches.isEmpty()) { box = null; audioRow = null; return; }
        LinearLayout column = new LinearLayout(a);
        column.setOrientation(LinearLayout.VERTICAL);
        LinearLayout autoRow = row("Quality", "");
        TextView autoWord = label("Auto", t.ink);
        autoWord.setPaddingRelative(0, 0, dp(8), 0);
        android.widget.Switch auto = new android.widget.Switch(a);
        auto.setContentDescription("Auto quality");
        autoRow.addView(autoWord);
        autoRow.addView(auto);
        LinearLayout sliderRow = new LinearLayout(a);
        sliderRow.setOrientation(LinearLayout.HORIZONTAL);
        sliderRow.setGravity(Gravity.CENTER_VERTICAL);
        sliderRow.setPaddingRelative(dp(16 + 64), 0, dp(16), 0);
        NotchSlider quality = new NotchSlider(a);
        TextView value = label("", t.ink);
        value.setGravity(Gravity.CENTER_VERTICAL | Gravity.END);
        sliderRow.addView(quality, new LinearLayout.LayoutParams(0, dp(48), 1f));
        sliderRow.addView(value, new LinearLayout.LayoutParams(dp(84), dp(48)));
        column.addView(autoRow, new LinearLayout.LayoutParams(-1, dp(HowSheet.ROW_DP)));
        column.addView(sliderRow, new LinearLayout.LayoutParams(-1, dp(HowSheet.ROW_DP)));
        box = column;
        Runnable paint = () -> {
            auto.setOnCheckedChangeListener(null);
            auto.setChecked(q.auto);
            auto.setEnabled(q.autoEnabled());
            autoWord.setAlpha(q.autoEnabled() ? 1f : 0.38f);
            quality.setEnabled(q.sliderEnabled());
            quality.show(q.thumb(notches, playing));
            value.setText(q.value(playing));
            value.setAlpha(q.audioOnly ? 0.38f : 1f);
        };
        Runnable[] wire = new Runnable[1];
        Runnable saved = () -> { save.accept(q.stored()); paint.run(); wire[0].run(); };
        wire[0] = () -> auto.setOnCheckedChangeListener((b, on) -> { q.auto(on, playing, notches); saved.run(); });
        quality.notches(notches.size(), q.thumb(notches, playing))
                .spoken(i -> q.auto ? q.spoken(playing) : "Quality, " + QualityRows.label(notches.get(i)))
                .onPick(new NotchSlider.Listener() {
                    @Override public void picked(int i) { q.pick(notches.get(i)); saved.run(); }
                    // A tap on the dimmed slider while Auto is on turns Auto off and takes the tapped notch.
                    @Override public void tappedWhileOff(int i) { if (!q.audioOnly) { q.pick(notches.get(i)); saved.run(); } }
                });
        dev.daylightstation.daylight.shellkit.UiTelemetry.tag(quality, "quality.slider");
        paint.run();
        wire[0].run();
        if (HowSheet.offersAudio(offered)) {
            LinearLayout audio = row("Audio only", "Saves data · screen can stay off");
            android.widget.Switch audioSwitch = new android.widget.Switch(a);
            audioSwitch.setContentDescription("Audio only");
            audioSwitch.setChecked(q.audioOnly);
            audioSwitch.setOnCheckedChangeListener((b, on) -> { q.audio(on); saved.run(); });
            audio.addView(audioSwitch);
            audioRow = audio;
        } else {
            audioRow = null;
        }
    }

    /** A 48 dp row: a 15 sp label with an optional 13 sp muted line under it, the control at the end. */
    private LinearLayout row(String label, String secondary) {
        LinearLayout row = new LinearLayout(a);
        row.setOrientation(LinearLayout.HORIZONTAL);
        row.setGravity(Gravity.CENTER_VERTICAL);
        row.setPaddingRelative(dp(16), 0, dp(16), 0);
        LinearLayout words = new LinearLayout(a);
        words.setOrientation(LinearLayout.VERTICAL);
        TextView l = label(label, t.ink);
        words.addView(l);
        if (!secondary.isEmpty()) {
            TextView s = t.text(a, secondary, Type.LABEL, t.inkMuted, false);
            s.setTextSize(android.util.TypedValue.COMPLEX_UNIT_SP, ItemPage.META_SP);
            s.setSingleLine(true);
            s.setEllipsize(android.text.TextUtils.TruncateAt.END);
            words.addView(s);
        }
        row.addView(words, new LinearLayout.LayoutParams(0, -2, 1f));
        return row;
    }

    private TextView label(String words, int color) {
        TextView v = t.text(a, words, Type.BODY, color, false);
        v.setTextSize(android.util.TypedValue.COMPLEX_UNIT_SP, ItemPage.SECONDARY_SP);
        v.setSingleLine(true);
        return v;
    }

    private int dp(int v) { return Math.round(v * d); }

    /**
     * The control in a sheet: "Quality", one scope line from the lexicon or the reason it plays lower
     * ({@code note}, "" for none), then the control.
     */
    static void sheet(Activity a, String note, List<String> offered, String stored, String live, Consumer<String> save) {
        BottomSheet sheet = new BottomSheet(a);
        DaylightTheme t = sheet.theme();
        float d = a.getResources().getDisplayMetrics().density;
        LinearLayout body = sheet.body();
        body.setPadding(0, 0, 0, Math.round(8 * d));
        TextView heading = t.text(a, "Quality", Type.TITLE, t.ink, true);
        heading.setAccessibilityHeading(true);
        heading.setMinHeight(Math.round(HowSheet.TITLE_DP * d));
        heading.setGravity(Gravity.CENTER_VERTICAL);
        heading.setPaddingRelative(Math.round(16 * d), 0, Math.round(16 * d), 0);
        body.addView(heading, new LinearLayout.LayoutParams(-1, -2));
        QualityControl c = new QualityControl(a, t, offered, stored, live, save);
        if (c.box != null) body.addView(c.box, new LinearLayout.LayoutParams(-1, Math.round(2 * HowSheet.ROW_DP * d)));
        if (c.audioRow != null) body.addView(c.audioRow, new LinearLayout.LayoutParams(-1, Math.round(HowSheet.ROW_DP * d)));
        if (note != null && !note.isEmpty()) {
            TextView scope = t.text(a, note, Type.CAPTION, t.inkMuted, false);
            scope.setPaddingRelative(Math.round(16 * d), Math.round(4 * d), Math.round(16 * d), Math.round(4 * d));
            body.addView(scope, new LinearLayout.LayoutParams(-1, -2));
        }
        sheet.show();
    }
}
