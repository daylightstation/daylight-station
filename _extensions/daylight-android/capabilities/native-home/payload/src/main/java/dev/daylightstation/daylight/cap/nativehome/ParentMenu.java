package dev.daylightstation.daylight.cap.nativehome;

import android.app.Activity;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Outline;
import android.os.Handler;
import android.os.Looper;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.ViewOutlineProvider;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.GridLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

import dev.daylightstation.daylight.shellkit.DaylightTheme;
import dev.daylightstation.daylight.shellkit.Space;
import dev.daylightstation.daylight.shellkit.UiTelemetry;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.List;

/**
 * Behind the parent code, over the locked home. A long press on the padlock opens the
 * six-digit pad; a right code goes straight to "Who's there?", the whole household with
 * their faces:
 *
 *   a child   what (a game on this tablet, or a video when home answers) and how long
 *             (15, 30, 60 min), which starts their timed session; while a session runs,
 *             its time left, More time and End
 *   an adult  no session and no timer: the tablet opens for them (the phone app's own
 *             screens), until they lock it or it goes idle (the capability's part)
 *
 * The pad is secret to telemetry (UiTelemetry.secret): no touch on it is recorded, so no
 * digit can reach the log. Each sheet reports itself as a screen (parent.pad, parent.who,
 * parent.what). It closes itself after IDLE_MS with no touch. Every slow step runs off the
 * main thread. Main thread only otherwise.
 */
final class ParentMenu {
    static final long IDLE_MS = 60_000;
    static final int[] MINUTES = { 15, 30, 60 };
    static final int MORE_MINUTES = 15;
    static final String OVERLAY_TAG = "parent-menu";
    static final String COMPONENT = "home";

    /** What the menu asks of the capability. Every method may be called off the main thread. */
    interface Actions {
        /** One code: "open", "wrong", "locked" or "not_set_up". */
        String tryCode(String code);
        /** Epoch ms the pad refuses codes until, or 0. */
        long lockedOutUntil();
        List<Roster.Person> people();
        /** The calendar year now, for who is an adult. */
        int yearNow();
        /** [{gameId, title, system, art?}] downloaded on this tablet. */
        JSONArray games();
        /** Whether home answers now. */
        boolean online();
        /** [{ref, title, thumbnail?}] for a search; throws when home does not answer. */
        JSONArray searchVideos(String text) throws Exception;
        /** Null when the session started, else why not. */
        String startSession(String forId, String kind, String ref, String title, int minutes);
        /** The running session ({for, experience{title}, remainingMs}), or null. */
        JSONObject activeSession();
        /** Null when it ended, else why not. */
        String endSession();
        /** Null when the running session got the minutes, else why not. */
        String moreTime(int minutes);
        /** Open the tablet for an adult. Null when it opened, else why not. */
        String openFor(String adultId);
        /** A telemetry event of the parent flow ("home.parent.<name>"). Never a digit of the code. */
        void event(String name, Object... keyValues);
    }

    private final Activity a;
    private final DaylightTheme theme;
    private final FrameLayout stage;
    private final Actions actions;
    private final Handler ui = new Handler(Looper.getMainLooper());
    private final java.util.concurrent.ExecutorService work = java.util.concurrent.Executors.newSingleThreadExecutor(r -> {
        Thread t = new Thread(r, "home-parent");
        t.setDaemon(true);
        return t;
    });
    private final Runnable idle = this::close;
    private FrameLayout overlay;
    private LinearLayout sheet;
    private Roster.Person who;
    private int minutes = MINUTES[1];
    /** The sheet showing, as a telemetry screen name, and since when (elapsed ms). */
    private String screen;
    private long screenSince;

    ParentMenu(Activity a, FrameLayout stage, Actions actions) {
        this.a = a;
        this.theme = DaylightTheme.of(a);
        this.stage = stage;
        this.actions = actions;
    }

    boolean isOpen() { return overlay != null; }

    // ── the frame ────────────────────────────────────────────────────────────

    private void frame(String title, String screenName) {
        if (overlay == null) {
            overlay = new FrameLayout(a) {
                @Override public boolean onInterceptTouchEvent(MotionEvent e) {
                    touched();
                    return false;
                }
            };
            overlay.setBackgroundColor(DaylightTheme.withAlpha(theme.background, 0xF2));
            overlay.setClickable(true);       // the home under it takes no touch
            overlay.setTag(OVERLAY_TAG);      // the home's burn-in drift leaves it still
            overlay.setElevation(Space.px(a, 16));
            stage.addView(overlay, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        }
        shown(screenName);
        overlay.removeAllViews();
        ScrollView scroll = new ScrollView(a);
        scroll.setFillViewport(false);
        sheet = new LinearLayout(a);
        sheet.setOrientation(LinearLayout.VERTICAL);
        int pad = Space.px(a, Space.XL);
        sheet.setPadding(pad, pad, pad, pad);
        sheet.setBackground(DaylightTheme.round(theme.surface, theme.radius(DaylightTheme.Radius.MEDIUM)));
        sheet.setElevation(Space.px(a, 6));
        LinearLayout head = new LinearLayout(a);
        head.setOrientation(LinearLayout.HORIZONTAL);
        head.setGravity(Gravity.CENTER_VERTICAL);
        TextView t = theme.text(a, title, DaylightTheme.Type.HEADLINE, theme.ink, true);
        head.addView(t, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
        TextView x = theme.text(a, "✕", DaylightTheme.Type.TITLE, theme.inkMuted, false);
        x.setGravity(Gravity.CENTER);
        x.setContentDescription("Close");
        x.setBackground(theme.pressable(DaylightTheme.round(0x00000000, Space.px(a, 24))));
        UiTelemetry.tag(x, "home.parent.close");
        x.setOnClickListener(v -> close());
        head.addView(x, new LinearLayout.LayoutParams(Space.px(a, 48), Space.px(a, 48)));
        sheet.addView(head);
        scroll.addView(sheet);
        int shorter = Math.min(stage.getWidth(), stage.getHeight());
        int width = Math.min(Space.px(a, 640), (int) (shorter * 0.92f));
        FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(width, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.CENTER);
        overlay.addView(scroll, lp);
        touched();
    }

    /** The sheet now showing, as a screen: the one before it is hidden. */
    private void shown(String name) {
        if (name.equals(screen)) return;
        hidden();
        screen = name;
        screenSince = android.os.SystemClock.elapsedRealtime();
        UiTelemetry.screenShown(COMPONENT, name);
    }

    private void hidden() {
        if (screen == null) return;
        UiTelemetry.screenHidden(COMPONENT, screen, android.os.SystemClock.elapsedRealtime() - screenSince);
        screen = null;
    }

    private void touched() {
        ui.removeCallbacks(idle);
        ui.postDelayed(idle, IDLE_MS);
    }

    void close() {
        ui.removeCallbacks(idle);
        if (overlay != null) stage.removeView(overlay);
        overlay = null;
        sheet = null;
        who = null;
        hidden();
        hideKeyboard();
    }

    void shutdown() {
        close();
        work.shutdownNow();
    }

    private TextView line(String text, DaylightTheme.Type type, int color) {
        TextView v = theme.text(a, text, type, color, false);
        v.setPadding(0, Space.px(a, Space.S), 0, 0);
        sheet.addView(v);
        return v;
    }

    /** A full-width row button. */
    private TextView row(String text, String tag, View.OnClickListener click) {
        TextView b = theme.text(a, text, DaylightTheme.Type.TITLE, theme.ink, true);
        b.setGravity(Gravity.CENTER_VERTICAL);
        int p = Space.px(a, Space.L);
        b.setPadding(p, 0, p, 0);
        b.setMinHeight(Space.px(a, 56));
        b.setBackground(theme.pressable(DaylightTheme.round(theme.surfaceVariant, theme.radius(DaylightTheme.Radius.SMALL))));
        UiTelemetry.tag(b, tag);
        b.setOnClickListener(click);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        lp.topMargin = Space.px(a, Space.S);
        sheet.addView(b, lp);
        return b;
    }

    private void later(java.util.concurrent.Callable<Runnable> job) {
        work.execute(() -> {
            Runnable then;
            try { then = job.call(); } catch (Exception e) { then = null; }
            final Runnable done = then;
            if (done != null) ui.post(() -> { if (overlay != null) done.run(); });
        });
    }

    // ── the pad ──────────────────────────────────────────────────────────────

    void openPad() {
        frame("Parent code", "parent.pad");
        line("The six digits from your phone", DaylightTheme.Type.BODY, theme.inkMuted);
        final CodePad pad = new CodePad(Totp.DIGITS);
        LinearLayout dots = new LinearLayout(a);
        dots.setGravity(Gravity.CENTER);
        dots.setPadding(0, Space.px(a, Space.XL), 0, Space.px(a, Space.S));
        final View[] dot = new View[Totp.DIGITS];
        for (int i = 0; i < dot.length; i++) {
            dot[i] = new View(a);
            LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(Space.px(a, 16), Space.px(a, 16));
            lp.setMargins(Space.px(a, Space.S), 0, Space.px(a, Space.S), 0);
            dots.addView(dot[i], lp);
        }
        sheet.addView(dots);
        final TextView message = theme.text(a, "", DaylightTheme.Type.BODY, theme.danger, false);
        message.setGravity(Gravity.CENTER);
        message.setMinHeight(Space.px(a, 28));
        sheet.addView(message);
        final Runnable paint = () -> {
            for (int i = 0; i < dot.length; i++) {
                dot[i].setBackground(DaylightTheme.round(i < pad.length() ? theme.ink : theme.outline, Space.px(a, 8)));
            }
        };
        paint.run();
        final Runnable lockedLine = new Runnable() {
            @Override public void run() {
                if (overlay == null) return;
                long left = actions.lockedOutUntil() - System.currentTimeMillis();
                if (left > 0) {
                    message.setText("Too many wrong codes. Try again in " + ((left + 999) / 1000) + " s");
                    ui.postDelayed(this, 1000);
                } else if (message.getText().toString().startsWith("Too many")) {
                    message.setText("");
                }
            }
        };
        lockedLine.run();

        GridLayout keys = new GridLayout(a);
        // No touch on the pad is recorded: a key's label is a digit of the code.
        UiTelemetry.secret(keys);
        keys.setColumnCount(3);
        keys.setUseDefaultMargins(false);
        int size = Space.px(a, 76), gap = Space.px(a, Space.S);
        for (String k : CodePad.KEYS) {
            TextView key = theme.text(a, CodePad.DELETE.equals(k) ? "⌫" : k, DaylightTheme.Type.HEADLINE, theme.ink, false);
            key.setGravity(Gravity.CENTER);
            GridLayout.LayoutParams lp = new GridLayout.LayoutParams();
            lp.width = size;
            lp.height = size;
            lp.setMargins(gap, gap, gap, gap);
            if (!k.isEmpty()) {
                key.setBackground(theme.pressable(DaylightTheme.round(theme.surfaceVariant, size / 2f)));
                key.setContentDescription(k);
                // Should a touch ever be recorded, it names no digit.
                UiTelemetry.tag(key, "home.parent.pad.key");
                key.setOnClickListener(v -> {
                    final String code = pad.press(k);
                    paint.run();
                    if (code == null) return;
                    later(() -> {
                        String r = actions.tryCode(code);
                        return () -> {
                            paint.run();
                            switch (r) {
                                case "open": openWho(); break;
                                case "locked": lockedLine.run(); break;
                                case "not_set_up": message.setText("The parent code is not set up on this tablet"); break;
                                default:
                                    message.setText("That code did not work");
                                    lockedLine.run();
                            }
                        };
                    });
                });
            }
            keys.addView(key, lp);
        }
        LinearLayout.LayoutParams kp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        kp.gravity = Gravity.CENTER_HORIZONTAL;
        kp.topMargin = Space.px(a, Space.S);
        sheet.addView(keys, kp);
    }

    private String nameOf(String id) {
        for (Roster.Person p : actions.people()) if (p.id.equals(id)) return p.shown();
        return id;
    }

    // ── who's there ──────────────────────────────────────────────────────────

    void openWho() {
        frame("Who's there?", "parent.who");
        List<Roster.Person> people = actions.people();
        if (people.isEmpty()) {
            line("The household's faces have not reached this tablet yet. They come once home answers.",
                    DaylightTheme.Type.BODY, theme.inkMuted);
            return;
        }
        final int year = actions.yearNow();
        GridLayout grid = new GridLayout(a);
        int cols = Roster.columnsFor(people.size());
        grid.setColumnCount(cols);
        int gap = Space.px(a, Space.S);
        int inner = sheetInnerWidth();
        int cardW = (inner - cols * 2 * gap) / cols;
        for (Roster.Person p : people) {
            final boolean adult = p.adult(year);
            LinearLayout card = new LinearLayout(a);
            card.setOrientation(LinearLayout.VERTICAL);
            card.setGravity(Gravity.CENTER_HORIZONTAL);
            int pv = Space.px(a, Space.L);
            card.setPadding(Space.px(a, Space.M), pv, Space.px(a, Space.M), pv);
            android.graphics.drawable.GradientDrawable border = DaylightTheme.round(theme.surface, theme.radius(DaylightTheme.Radius.MEDIUM));
            border.setStroke(Space.px(a, 2), theme.outline);
            card.setBackground(theme.pressable(border));
            card.addView(avatar(p, Space.px(a, 72)));
            TextView name = theme.text(a, p.shown(), DaylightTheme.Type.TITLE, theme.ink, true);
            name.setGravity(Gravity.CENTER);
            name.setPadding(0, Space.px(a, Space.S), 0, 0);
            card.addView(name);
            card.setContentDescription(p.shown());
            UiTelemetry.tag(card, "home.parent.who");
            card.setOnClickListener(v -> {
                actions.event("who_picked", "for", p.id, "adult", adult);
                if (adult) openForAdult(p);
                else openWhat(p);
            });
            GridLayout.LayoutParams lp = new GridLayout.LayoutParams();
            lp.width = cardW;
            lp.setMargins(gap, gap, gap, gap);
            grid.addView(card, lp);
        }
        LinearLayout.LayoutParams gp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        gp.gravity = Gravity.CENTER_HORIZONTAL;
        gp.topMargin = Space.px(a, Space.L);
        sheet.addView(grid, gp);
    }

    private void openForAdult(Roster.Person p) {
        later(() -> {
            String failed = actions.openFor(p.id);
            return () -> {
                if (failed == null) close();
                else line("Not opened: " + failed, DaylightTheme.Type.BODY, theme.danger);
            };
        });
    }

    private int sheetInnerWidth() {
        int shorter = Math.min(stage.getWidth(), stage.getHeight());
        return Math.min(Space.px(a, 640), (int) (shorter * 0.92f)) - 2 * Space.px(a, Space.XL);
    }

    /** A round face: the cached avatar. A person whose face has not arrived yet gets a plain disc. */
    private View avatar(Roster.Person p, int size) {
        ImageView v = new ImageView(a);
        v.setScaleType(ImageView.ScaleType.CENTER_CROP);
        v.setBackground(DaylightTheme.round(theme.surfaceVariant, size / 2f));
        v.setOutlineProvider(new ViewOutlineProvider() {
            @Override public void getOutline(View view, Outline o) { o.setOval(0, 0, view.getWidth(), view.getHeight()); }
        });
        v.setClipToOutline(true);
        if (p.avatar != null) {
            Bitmap b = BitmapFactory.decodeFile(p.avatar.getPath());
            if (b != null) v.setImageBitmap(b);
        }
        v.setLayoutParams(new LinearLayout.LayoutParams(size, size));
        return v;
    }

    // ── a child: what and how long, or the session running ──────────────────

    void openWhat(Roster.Person p) {
        who = p;
        frame("For " + p.shown(), "parent.what");
        final TextView running = line("", DaylightTheme.Type.BODY, theme.ink);
        running.setVisibility(View.GONE);
        final LinearLayout sessionRows = new LinearLayout(a);
        sessionRows.setOrientation(LinearLayout.VERTICAL);
        sessionRows.setVisibility(View.GONE);
        sheet.addView(sessionRows);
        later(() -> {
            JSONObject s = actions.activeSession();
            return () -> {
                if (s == null) return;
                JSONObject x = s.optJSONObject("experience");
                long min = (s.optLong("remainingMs") + 59_999) / 60_000;
                running.setText("Now: " + nameOf(s.optString("for")) + ", "
                        + (x == null ? "" : x.optString("title", x.optString("ref"))) + ", " + min + " min left");
                running.setVisibility(View.VISIBLE);
                sessionRows.setVisibility(View.VISIBLE);
            };
        });
        LinearLayout keep = sheet;
        sheet = sessionRows;
        row("More time (+" + MORE_MINUTES + " min)", "home.parent.more_time", v -> later(() -> {
            String failed = actions.moreTime(MORE_MINUTES);
            return () -> { if (failed == null) openWhat(p); else running.setText("No more time: " + failed); };
        }));
        row("End the session", "home.parent.end", v -> later(() -> {
            String failed = actions.endSession();
            return () -> { if (failed == null) openWhat(p); else running.setText("Not ended: " + failed); };
        }));
        sheet = keep;

        LinearLayout chips = new LinearLayout(a);
        chips.setOrientation(LinearLayout.HORIZONTAL);
        chips.setPadding(0, Space.px(a, Space.M), 0, 0);
        final TextView[] chip = new TextView[MINUTES.length];
        final Runnable paint = () -> {
            for (int i = 0; i < chip.length; i++) {
                boolean on = MINUTES[i] == minutes;
                chip[i].setTextColor(on ? theme.onPrimary : theme.ink);
                chip[i].setBackground(theme.pressable(DaylightTheme.round(on ? theme.primary : theme.surfaceVariant, theme.radius(DaylightTheme.Radius.LARGE))));
            }
        };
        for (int i = 0; i < MINUTES.length; i++) {
            final int m = MINUTES[i];
            chip[i] = theme.text(a, m + " min", DaylightTheme.Type.LABEL, theme.ink, true);
            chip[i].setGravity(Gravity.CENTER);
            chip[i].setMinHeight(Space.px(a, 44));
            int ph = Space.px(a, Space.L);
            chip[i].setPadding(ph, 0, ph, 0);
            UiTelemetry.tag(chip[i], "home.parent.minutes");
            chip[i].setOnClickListener(v -> { minutes = m; paint.run(); });
            LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
            lp.rightMargin = Space.px(a, Space.S);
            chips.addView(chip[i], lp);
        }
        paint.run();
        line("How long", DaylightTheme.Type.LABEL, theme.inkMuted).setPadding(0, Space.px(a, Space.L), 0, 0);
        sheet.addView(chips);
        final TextView status = theme.text(a, "", DaylightTheme.Type.BODY, theme.danger, false);
        status.setPadding(0, Space.px(a, Space.S), 0, 0);
        sheet.addView(status);

        line("Games on this tablet", DaylightTheme.Type.LABEL, theme.inkMuted).setPadding(0, Space.px(a, Space.L), 0, 0);
        JSONArray games = actions.games();
        if (games.length() == 0) line("No game is downloaded on this tablet", DaylightTheme.Type.BODY, theme.inkMuted);
        for (int i = 0; i < games.length(); i++) {
            JSONObject g = games.optJSONObject(i);
            if (g == null) continue;
            String title = g.optString("title", g.optString("gameId"));
            TextView r = row(title, "home.parent.game", v -> start(status, "game", g.optString("gameId"), title));
            String art = g.optString("art", "");
            if (!art.isEmpty()) {
                Bitmap b = BitmapFactory.decodeFile(art);
                if (b != null) {
                    int s = Space.px(a, 40);
                    android.graphics.drawable.BitmapDrawable d = new android.graphics.drawable.BitmapDrawable(a.getResources(), Bitmap.createScaledBitmap(b, s, s * b.getHeight() / Math.max(1, b.getWidth()), true));
                    r.setCompoundDrawablesRelativeWithIntrinsicBounds(d, null, null, null);
                    r.setCompoundDrawablePadding(Space.px(a, Space.M));
                }
            }
        }

        line("Videos", DaylightTheme.Type.LABEL, theme.inkMuted).setPadding(0, Space.px(a, Space.L), 0, 0);
        final TextView videoNote = line("Checking whether home answers...", DaylightTheme.Type.BODY, theme.inkMuted);
        final LinearLayout search = new LinearLayout(a);
        search.setOrientation(LinearLayout.HORIZONTAL);
        search.setVisibility(View.GONE);
        final EditText q = new EditText(a);
        theme.style(q, DaylightTheme.Type.BODY, theme.ink, false);
        q.setHint("Search for a video");
        q.setSingleLine(true);
        search.addView(q, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
        TextView go = theme.text(a, "Search", DaylightTheme.Type.LABEL, theme.onPrimary, true);
        go.setGravity(Gravity.CENTER);
        int ph = Space.px(a, Space.L);
        go.setPadding(ph, 0, ph, 0);
        go.setMinHeight(Space.px(a, 44));
        go.setBackground(theme.pressable(DaylightTheme.round(theme.primary, theme.radius(DaylightTheme.Radius.LARGE))));
        UiTelemetry.tag(go, "home.parent.video_search");
        search.addView(go);
        sheet.addView(search);
        final LinearLayout results = new LinearLayout(a);
        results.setOrientation(LinearLayout.VERTICAL);
        sheet.addView(results);
        go.setOnClickListener(v -> {
            String text = q.getText().toString().trim();
            if (text.isEmpty()) return;
            hideKeyboard();
            videoNote.setText("Searching...");
            later(() -> {
                JSONArray found;
                try { found = actions.searchVideos(text); }
                catch (Exception e) {
                    actions.event("video_search", "failed", true);
                    return () -> videoNote.setText("Home did not answer the search");
                }
                // The count, never what was typed.
                actions.event("video_search", "results", found.length());
                return () -> {
                    results.removeAllViews();
                    videoNote.setText(found.length() == 0 ? "Nothing found" : "");
                    LinearLayout before = sheet;
                    for (int i = 0; i < found.length(); i++) {
                        JSONObject f = found.optJSONObject(i);
                        if (f == null) continue;
                        String title = f.optString("title", f.optString("ref"));
                        sheet = results;
                        row(title, "home.parent.video", x -> start(status, "video", f.optString("ref"), title));
                        sheet = before;
                    }
                };
            });
        });
        later(() -> {
            boolean online = actions.online();
            return () -> {
                videoNote.setText(online ? "" : "Videos need home, and home does not answer now");
                search.setVisibility(online ? View.VISIBLE : View.GONE);
            };
        });
        row("Back", "home.parent.back", v -> openWho());
    }

    private void start(TextView status, String kind, String ref, String title) {
        final Roster.Person p = who;
        if (p == null) return;
        final int m = minutes;
        actions.event("item_picked", "for", p.id, "kind", kind, "ref", ref, "minutes", m);
        status.setText("Starting...");
        later(() -> {
            String failed = actions.startSession(p.id, kind, ref, title, m);
            return () -> {
                if (failed == null) close();
                else status.setText("Not started: " + failed);
            };
        });
    }

    private void hideKeyboard() {
        android.view.inputmethod.InputMethodManager imm =
                (android.view.inputmethod.InputMethodManager) a.getSystemService(android.content.Context.INPUT_METHOD_SERVICE);
        if (imm != null) imm.hideSoftInputFromWindow(stage.getWindowToken(), 0);
    }
}
