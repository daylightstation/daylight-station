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
        TextView heading = t.text(this, PrivacyWords.TITLE, Type.DISPLAY, t.ink, true);
        if (android.os.Build.VERSION.SDK_INT >= 28) heading.setAccessibilityHeading(true);
        page.addView(heading);
        statement = t.text(this, PrivacyWords.statement(""), Type.BODY, t.inkMuted, false);
        statement.setPadding(0, dp(Space.S), 0, 0);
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
        for (int i = 0; entries != null && i < entries.length(); i++) {
            JSONObject e = entries.optJSONObject(i);
            if (e != null) cards.addView(entryCard(e), cardParams());
        }
        JSONObject location = page.optJSONObject("location");
        if (location != null) cards.addView(locationCard(location), cardParams());
        JSONArray keys = page.optJSONArray("keys");
        if (keys != null && keys.length() > 0) cards.addView(keysCard(keys), cardParams());
        int y = keepScrollY;
        keepScrollY = -1;
        if (y >= 0) scroll.post(() -> scroll.scrollTo(0, y));
        bringFocusIntoView();
    }

    private View entryCard(JSONObject e) {
        String id = e.optString("id"), label = e.optString("label", id);
        boolean switchable = e.optBoolean("switchable"), on = e.optBoolean("on", true), granted = e.optBoolean("granted");
        LinearLayout card = card(PrivacyWords.entryFocus(id));
        LinearLayout top = new LinearLayout(this);
        top.setOrientation(LinearLayout.HORIZONTAL);
        top.setGravity(Gravity.CENTER_VERTICAL);
        TextView headline = t.text(this, label, Type.TITLE, t.ink, true);
        top.addView(headline, new LinearLayout.LayoutParams(0, -2, 1));
        if (switchable) {
            Switch control = Toggle.create(this, on, label);
            // Set before the listener, and the page is drawn anew after each change: only the person moves it.
            control.setOnCheckedChangeListener((button, checked) -> setSwitch(id, label, checked, (Switch) button));
            top.addView(control);
        }
        card.addView(top);
        String uses = e.optString("uses", "");
        if (!uses.isEmpty()) card.addView(line(uses, Type.BODY, t.ink, Space.XS));
        String sendsTo = e.optString("sendsTo", "");
        if (!sendsTo.isEmpty()) card.addView(line(PrivacyWords.GOES_TO + sendsTo, Type.LABEL, t.inkMuted, Space.XS));
        String status = PrivacyWords.status(switchable, on, granted);
        card.addView(line(status, Type.LABEL, "Not allowed".equals(status) ? t.attention : t.inkMuted, Space.S));
        String check = e.optString("check", "");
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
            card.addView(settings, lp);
        }
        return card;
    }

    private View locationCard(JSONObject location) {
        LinearLayout card = card("location");
        card.addView(t.text(this, PrivacyWords.LOCATION_TITLE, Type.TITLE, t.ink, true));
        String state = location.optString("state", "");
        card.addView(line(PrivacyWords.location(state, location.optString("detail", "")), Type.BODY,
                "refused".equals(state) ? t.attention : t.ink, Space.XS));
        return card;
    }

    private View keysCard(JSONArray keys) {
        LinearLayout card = card("keys");
        card.addView(t.text(this, PrivacyWords.KEYS_TITLE, Type.TITLE, t.ink, true));
        for (int i = 0; i < keys.length(); i++) {
            JSONObject k = keys.optJSONObject(i);
            if (k == null) continue;
            card.addView(line(PrivacyWords.keyPurpose(k.optString("purpose")), Type.BODY, t.ink, Space.S));
            card.addView(line(PrivacyWords.keyStatus(k.optString("status")), Type.LABEL, t.inkMuted, 0));
        }
        card.addView(line(PrivacyWords.KEYS_NOTE, Type.LABEL, t.inkMuted, Space.M));
        return card;
    }

    /** A filled, rounded card tagged with its focus name. */
    private LinearLayout card(String tag) {
        LinearLayout card = column();
        card.setTag(tag);
        card.setPadding(dp(Space.L), dp(Space.M), dp(Space.L), dp(Space.S));
        card.setBackground(t.round(t.surface, Radius.MEDIUM));
        return card;
    }

    private TextView line(String words, Type type, int color, int topDp) {
        TextView v = t.text(this, words, type, color, false);
        v.setPadding(0, dp(topDp), 0, 0);
        return v;
    }

    private LinearLayout.LayoutParams cardParams() {
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(-1, -2);
        lp.bottomMargin = dp(Space.M);
        return lp;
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
            target.setBackground(t.round(t.attentionContainer, Radius.MEDIUM));
            main.postDelayed(() -> target.setBackground(t.round(t.surface, Radius.MEDIUM)), HIGHLIGHT_MS);
        });
    }

    private LinearLayout column() {
        LinearLayout layout = new LinearLayout(this);
        layout.setOrientation(LinearLayout.VERTICAL);
        return layout;
    }

    private int dp(int v) { return Space.px(this, v); }
}
