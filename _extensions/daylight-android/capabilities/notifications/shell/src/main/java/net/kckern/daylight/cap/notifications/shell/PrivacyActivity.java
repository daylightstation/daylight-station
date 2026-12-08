package net.kckern.daylight.cap.notifications.shell;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.Gravity;
import android.view.View;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.Switch;
import android.widget.TextView;
import android.widget.Toast;

import net.kckern.daylight.api.PayloadPort;
import net.kckern.daylight.shellkit.Buttons;
import net.kckern.daylight.shellkit.DaylightTheme;
import net.kckern.daylight.shellkit.DaylightTheme.Radius;
import net.kckern.daylight.shellkit.DaylightTheme.Type;
import net.kckern.daylight.shellkit.MaxWidthFrame;
import net.kckern.daylight.shellkit.PayloadReady;
import net.kckern.daylight.shellkit.ShellStart;
import net.kckern.daylight.shellkit.Space;
import net.kckern.daylight.shellkit.SpecialPermissionChecks;
import net.kckern.daylight.shellkit.Toggle;
import net.kckern.daylight.shellkit.WindowClass;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Permissions & data: every special permission this build asks for, what it is for, where
 * its data goes, whether Android allows it, and, where the person may turn the feature
 * off, its switch. Then the location trail's state and this phone's keys. Everything is
 * read from the payload's "privacy" port (the notifications capability, GET /privacy) and
 * read again each time the screen comes back.
 *
 * Opened from the phone's Connect tab and from every setup notice (daylight://settings,
 * settings/permission/<id>, settings/location, settings/keys, through the link activity).
 * The extra {@link #FOCUS} names the card to scroll to and light up briefly:
 * permission/<id>, location or keys (PrivacyWords.focus).
 */
public final class PrivacyActivity extends Activity {
    /** The card to bring into view: permission/<id>, location or keys. */
    public static final String FOCUS = "focus";
    static final String PORT = "privacy";
    private static final long WAIT_MS = 6000;
    private static final long HIGHLIGHT_MS = 1600;

    private final Handler main = new Handler(Looper.getMainLooper());
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private DaylightTheme t;
    private ScrollView scroll;
    private TextView statement;
    private LinearLayout cards;
    private String rendered = "";
    private String focus = "";
    /** The scroll position to put back after the next render (a switch moved); -1 for none. */
    private int keepScrollY = -1;
    private boolean active;
    private boolean loading;

    @Override protected void attachBaseContext(Context base) {
        super.attachBaseContext(DaylightTheme.wrap(base));
    }

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        if (getActionBar() != null) getActionBar().setDisplayHomeAsUpEnabled(true);
        net.kckern.daylight.shellkit.UiTelemetry.install(this);
        setTitle(PrivacyWords.TITLE);
        focus = state == null ? PrivacyWords.focus(getIntent().getStringExtra(FOCUS)) : "";
        t = DaylightTheme.of(this);
        scroll = new ScrollView(this);
        scroll.setBackgroundColor(t.background);
        scroll.setFillViewport(true);
        getWindow().setStatusBarColor(t.background);
        getWindow().setNavigationBarColor(t.background);
        getWindow().getDecorView().setSystemUiVisibility(t.dark ? 0 : View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR
                | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);
        LinearLayout page = column();
        page.setPadding(0, dp(Space.XL), 0, dp(Space.XL));
        // The title is the action bar's: the page opens on the statement, then the groups.
        page.setPadding(0, dp(Space.S), 0, dp(Space.XL));
        statement = t.text(this, PrivacyWords.statement(""), Type.LABEL, t.inkMuted, false);
        page.addView(statement);
        cards = column();
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(-1, -2);
        lp.topMargin = dp(Space.L);
        page.addView(cards, lp);
        scroll.addView(MaxWidthFrame.centred(this, page, WindowClass.READABLE_MAX_DP));
        setContentView(scroll);
        ShellStart.ensure(this);
    }

    /** A notice tapped while the page is open: the new card comes into view. */
    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        focus = PrivacyWords.focus(intent.getStringExtra(FOCUS));
        rendered = "";
    }

    @Override protected void onResume() {
        super.onResume();
        active = true;
        load();
    }

    @Override protected void onPause() {
        active = false;
        super.onPause();
    }

    @Override protected void onDestroy() {
        worker.shutdownNow();
        main.removeCallbacksAndMessages(null);
        super.onDestroy();
    }

    @Override public boolean onOptionsItemSelected(android.view.MenuItem item) {
        if (item.getItemId() == android.R.id.home) { finish(); return true; }
        return super.onOptionsItemSelected(item);
    }

    // ── the payload ───────────────────────────────────────────────────────────

    private void load() {
        if (loading) return;
        loading = true;
        ShellStart.ensure(this);
        if (cards.getChildCount() == 0) showWaiting(PayloadReady.now(PORT).ready() ? "Loading…" : PayloadReady.now(PORT).words());
        worker.execute(() -> {
            JSONObject answer = ask("{\"op\":\"get\"}");
            main.post(() -> {
                loading = false;
                if (isFinishing() || isDestroyed()) return;
                if (answer == null || !answer.optBoolean("ok")) {
                    // Cards already shown stay; an empty page says why.
                    if (rendered.isEmpty()) {
                        PayloadReady.Answer now = PayloadReady.now(PORT);
                        showWaiting(now.ready() ? "This page did not load. Try again in a moment." : now.words());
                    }
                    return;
                }
                render(answer);
            });
        });
    }

    /** Null when the payload did not answer. Never on the main thread. */
    private JSONObject ask(String request) {
        try {
            return new JSONObject(PayloadPort.named(PORT).call(request, WAIT_MS));
        } catch (Exception unavailable) {
            return null;
        }
    }

    private void setSwitch(String id, String label, boolean on, Switch control) {
        Buttons.enable(control, false);
        worker.execute(() -> {
            JSONObject answer = null;
            try {
                answer = ask(new JSONObject().put("op", "set").put("id", id).put("on", on).toString());
            } catch (org.json.JSONException impossible) { /* answered as a failure below */ }
            JSONObject result = answer;
            main.post(() -> {
                if (isFinishing() || isDestroyed()) return;
                Buttons.enable(control, true);
                // The page is drawn again from the payload's answer, so the switch shows what holds.
                if (result == null || !result.optBoolean("ok")) {
                    Toast.makeText(this, label + " could not be turned " + (on ? "on" : "off") + ". Try again.", Toast.LENGTH_SHORT).show();
                }
                // Drawn anew from the answer: the page stays where the person was.
                keepScrollY = scroll.getScrollY();
                rendered = "";
                load();
            });
        });
    }

    // ── the page ──────────────────────────────────────────────────────────────

    private void showWaiting(String words) {
        cards.removeAllViews();
        rendered = "";
        cards.addView(t.text(this, words, Type.BODY, t.inkMuted, false));
    }

    private void render(JSONObject page) {
        String next = page.toString();
        if (next.equals(rendered)) return;
        rendered = next;
        statement.setText(PrivacyWords.statement(page.optString("server", "")));
        cards.removeAllViews();
        JSONArray entries = page.optJSONArray("entries");
        if (entries != null && entries.length() > 0) {
            LinearLayout group = group("Permissions");
            for (int i = 0; i < entries.length(); i++) {
                JSONObject e = entries.optJSONObject(i);
                if (e != null) addRow(group, entryRow(e));
            }
        }
        JSONObject location = page.optJSONObject("location");
        if (location != null) {
            String state = location.optString("state", "");
            LinearLayout group = group(PrivacyWords.LOCATION_TITLE);
            addRow(group, row("location", R_LOCATION, PrivacyWords.LOCATION_TITLE,
                    PrivacyWords.location(state, location.optString("detail", "")), "refused".equals(state), null, null));
        }
        JSONArray keys = page.optJSONArray("keys");
        if (keys != null && keys.length() > 0) {
            LinearLayout group = group(PrivacyWords.KEYS_TITLE);
            group.setTag("keys");
            for (int i = 0; i < keys.length(); i++) {
                JSONObject k = keys.optJSONObject(i);
                if (k == null) continue;
                String purpose = k.optString("purpose");
                addRow(group, row(null, "biometric".equals(purpose) ? R_FINGERPRINT : R_KEY, PrivacyWords.keyPurpose(purpose),
                        PrivacyWords.keyStatus(k.optString("status")), false, null, null));
            }
            TextView note = line(PrivacyWords.KEYS_NOTE, Type.LABEL, t.inkMuted, Space.XS);
            note.setPadding(dp(Space.XS), dp(Space.XS), dp(Space.XS), 0);
            cards.addView(note);
        }
        int y = keepScrollY;
        keepScrollY = -1;
        if (y >= 0) scroll.post(() -> scroll.scrollTo(0, y));
        bringFocusIntoView();
    }

    private static final int R_LOCATION = net.kckern.daylight.shellkit.R.drawable.daylight_ic_location;
    private static final int R_FINGERPRINT = net.kckern.daylight.shellkit.R.drawable.daylight_ic_fingerprint;
    private static final int R_KEY = net.kckern.daylight.shellkit.R.drawable.daylight_ic_key;

    /** The Material icon for a permission's check (Apache 2.0, shell-kit). */
    private static int iconFor(String check) {
        switch (check) {
            case "postNotifications": return net.kckern.daylight.shellkit.R.drawable.daylight_ic_notifications;
            case "fullScreenIntent": return net.kckern.daylight.shellkit.R.drawable.daylight_ic_fullscreen;
            case "batteryUnrestricted": return net.kckern.daylight.shellkit.R.drawable.daylight_ic_battery;
            case "nfcOn": return net.kckern.daylight.shellkit.R.drawable.daylight_ic_nfc;
            case "biometricEnrolled": return R_FINGERPRINT;
            case "activityRecognition": return net.kckern.daylight.shellkit.R.drawable.daylight_ic_walk;
            case "fineLocation": case "backgroundLocation": case "locationOn": return R_LOCATION;
            default: return net.kckern.daylight.shellkit.R.drawable.daylight_ic_shield;
        }
    }

    /**
     * A permission as one row: its icon, its name, Allowed / Not allowed / Off, and its switch where it has one.
     * A tap opens what it is for, where its data goes and the Android settings button under it.
     */
    private View entryRow(JSONObject e) {
        String id = e.optString("id"), label = e.optString("label", id), check = e.optString("check", "");
        boolean switchable = e.optBoolean("switchable"), on = e.optBoolean("on", true), granted = e.optBoolean("granted");
        String status = PrivacyWords.status(switchable, on, granted);
        Switch control = null;
        if (switchable) {
            control = Toggle.create(this, on, label);
            // Set before the listener, and the page is drawn anew after each change: only the person moves it.
            control.setOnCheckedChangeListener((button, checked) -> setSwitch(id, label, checked, (Switch) button));
        }
        LinearLayout details = column();
        details.setPadding(dp(Space.M + 40 + Space.M), 0, dp(Space.M), dp(Space.XS));
        String uses = e.optString("uses", "");
        if (!uses.isEmpty()) details.addView(line(uses, Type.LABEL, t.ink, 0));
        String sendsTo = e.optString("sendsTo", "");
        if (!sendsTo.isEmpty()) details.addView(line(PrivacyWords.GOES_TO + sendsTo, Type.LABEL, t.inkMuted, Space.XS));
        if (!check.isEmpty()) {
            TextView settings = Buttons.text(this, PrivacyWords.ANDROID_SETTINGS);
            settings.setContentDescription(PrivacyWords.ANDROID_SETTINGS + ", " + label);
            settings.setOnClickListener(v -> {
                if (!SpecialPermissionChecks.openGrantScreen(this, check)) {
                    Toast.makeText(this, "Open Settings to allow " + label, Toast.LENGTH_SHORT).show();
                }
            });
            LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(-2, -2);
            lp.setMarginStart(-dp(Space.M));
            details.addView(settings, lp);
        }
        details.setVisibility(View.GONE);
        return row(PrivacyWords.entryFocus(id), iconFor(check), label, status, "Not allowed".equals(status), control, details);
    }

    /**
     * One row: a 40 dp icon tile, the name over its state, and at the end a switch, or a chevron when the row
     * opens details. {@code tag} names it for a notice's focus (null for none).
     */
    private LinearLayout row(String tag, int icon, String name, String state, boolean attention, Switch control, View details) {
        LinearLayout wrap = column();
        if (tag != null) wrap.setTag(tag);
        LinearLayout r = new LinearLayout(this);
        r.setGravity(Gravity.CENTER_VERTICAL);
        r.setMinimumHeight(dp(64));
        r.setPadding(dp(Space.M), dp(Space.S), dp(Space.M), dp(Space.S));
        android.widget.ImageView badge = new android.widget.ImageView(this);
        badge.setImageResource(icon);
        badge.setImageTintList(android.content.res.ColorStateList.valueOf(attention ? t.attention : t.primary));
        badge.setBackground(t.round(t.surfaceVariant, Radius.SMALL));
        badge.setPadding(dp(8), dp(8), dp(8), dp(8));
        badge.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
        r.addView(badge, new LinearLayout.LayoutParams(dp(40), dp(40)));
        LinearLayout words = column();
        words.setPaddingRelative(dp(Space.M), 0, dp(Space.S), 0);
        words.addView(t.text(this, name, Type.BODY, t.ink, true));
        if (state != null && !state.isEmpty()) words.addView(t.text(this, state, Type.LABEL, attention ? t.attention : t.inkMuted, false));
        r.addView(words, new LinearLayout.LayoutParams(0, -2, 1));
        if (control != null) r.addView(control);
        wrap.addView(r);
        if (details != null) {
            android.widget.ImageView chevron = new android.widget.ImageView(this);
            chevron.setImageResource(net.kckern.daylight.shellkit.R.drawable.daylight_ic_chevron);
            chevron.setImageTintList(android.content.res.ColorStateList.valueOf(t.inkMuted));
            chevron.setRotation(90);
            chevron.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
            if (control == null) r.addView(chevron, new LinearLayout.LayoutParams(dp(24), dp(24)));
            else {
                LinearLayout.LayoutParams clp = new LinearLayout.LayoutParams(dp(24), dp(24));
                clp.setMarginStart(dp(Space.S));
                r.addView(chevron, 2, clp);
            }
            wrap.addView(details);
            r.setBackground(t.pressable(null));
            r.setContentDescription(name + ", " + state + ". Details");
            r.setOnClickListener(v -> {
                boolean open = details.getVisibility() != View.VISIBLE;
                details.setVisibility(open ? View.VISIBLE : View.GONE);
                chevron.setRotation(open ? -90 : 90);
            });
        } else {
            r.setContentDescription(name + ", " + state);
        }
        return wrap;
    }

    /** A titled group: a small heading over one rounded container whose rows are split by hairlines. */
    private LinearLayout group(String heading) {
        TextView h = t.text(this, heading, Type.LABEL, t.inkMuted, true);
        h.setPadding(dp(Space.XS), dp(Space.L), 0, dp(Space.XS));
        if (android.os.Build.VERSION.SDK_INT >= 28) h.setAccessibilityHeading(true);
        cards.addView(h);
        LinearLayout g = column();
        g.setBackground(t.round(t.surface, Radius.MEDIUM));
        g.setClipToOutline(true);
        cards.addView(g, new LinearLayout.LayoutParams(-1, -2));
        return g;
    }

    private void addRow(LinearLayout group, View row) {
        if (group.getChildCount() > 0) {
            View rule = new View(this);
            rule.setBackgroundColor(t.background);
            LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(-1, Math.max(1, dp(1) / 2));
            lp.setMarginStart(dp(Space.M + 40 + Space.M));
            group.addView(rule, lp);
        }
        group.addView(row);
    }

    private TextView line(String words, Type type, int color, int topDp) {
        TextView v = t.text(this, words, type, color, false);
        v.setPadding(0, dp(topDp), 0, 0);
        return v;
    }

    /** Once per open (or per notice tapped while open): scroll to the card and light it up briefly. */
    /** Once, at the first render after the focus was set: a card that is not on the page is not waited for. */
    private void bringFocusIntoView() {
        String wanted = focus;
        focus = "";
        if (wanted.isEmpty()) return;
        View target = cards.findViewWithTag(wanted);
        if (target == null) return;
        scroll.post(() -> {
            int y = 0;
            for (View v = target; v != null && v != scroll; v = (View) v.getParent()) y += v.getTop();
            scroll.smoothScrollTo(0, Math.max(0, y - dp(Space.L)));
            android.graphics.drawable.Drawable was = target.getBackground();
            target.setBackground(t.round(t.attentionContainer, Radius.MEDIUM));
            main.postDelayed(() -> target.setBackground(was), HIGHLIGHT_MS);
        });
    }

    private LinearLayout column() {
        LinearLayout layout = new LinearLayout(this);
        layout.setOrientation(LinearLayout.VERTICAL);
        return layout;
    }

    private int dp(int v) { return Space.px(this, v); }
}
