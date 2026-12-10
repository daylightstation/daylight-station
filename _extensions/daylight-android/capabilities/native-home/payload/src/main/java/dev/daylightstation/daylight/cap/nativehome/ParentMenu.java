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
import android.widget.FrameLayout;
import android.widget.GridLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

import dev.daylightstation.daylight.shellkit.DaylightTheme;
import dev.daylightstation.daylight.shellkit.Space;
import dev.daylightstation.daylight.shellkit.UiTelemetry;


import java.util.List;

/**
 * Behind the parent code, over the locked home. A long press on the padlock opens the
 * six-digit pad; a right code goes straight to "Who's there?", the whole household with
 * their faces:
 *
 *   a child   straight into their space (KidSpace), with its timer running
 *   an adult  no session and no timer: the tablet opens for them (the phone app's own
 *             screens), until they lock it or it sleeps too long (the capability's part)
 *
 * The pad is also the code asked inside a child's space ({@link #openPad(Runnable)}).
 * It is secret to telemetry (UiTelemetry.secret): no touch on it is recorded, so no digit
 * can reach the log. Each sheet reports itself as a screen (parent.pad, parent.who). It
 * closes itself after IDLE_MS with no touch. Every slow step runs off the main thread.
 * Main thread only otherwise.
 */
final class ParentMenu {
    static final long IDLE_MS = 60_000;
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
        /** Open the tablet for an adult. Null when it opened, else why not. */
        String openFor(String adultId);
        /** A child's space, its timer started. Null when it opened, else why not. */
        String openSpace(String childId);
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
    /** The sheet showing, as a telemetry screen name, and since when (elapsed ms). */
    private String screen;
    private long screenSince;

    ParentMenu(Activity a, FrameLayout stage, Actions actions) {
        this.a = a;
        this.theme = DaylightTheme.of(a);
        this.stage = stage;
        this.actions = actions;
    }

    /** The pad held in a card of a screen (the child's space), not over the home. */
    private android.view.ViewGroup inline;
    private Runnable inlineClosed;

    boolean isOpen() { return overlay != null || inline != null; }

    /** Main thread: the sheet is up, over the home or in its card. */
    private boolean up() { return overlay != null || inline != null; }

    /**
     * The pad in {@code card}, a part of the screen that holds it: the screen keeps its own
     * layout, the card shows the pad. {@code closed} runs when it closes, opened or not.
     */
    void openPadIn(android.view.ViewGroup card, Runnable onOpen, Runnable closed) {
        close();
        inline = card;
        inlineClosed = closed;
        openPad(onOpen);
    }

    // ── the frame ────────────────────────────────────────────────────────────

    private void frame(String title, String screenName) {
        if (inline != null) {
            shown(screenName);
            inline.removeAllViews();
            sheet = new LinearLayout(a);
            sheet.setOrientation(LinearLayout.VERTICAL);
            int pad = Space.px(a, Space.L);
            sheet.setPadding(pad, pad, pad, pad);
            sheet.addView(head(title));
            inline.addView(sheet, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));
            inline.setVisibility(View.VISIBLE);
            touched();
            return;
        }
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
        // The card is the scroll's own rounded shape, shadow and all: no square corner shows behind it.
        scroll.setBackground(DaylightTheme.round(theme.surface, theme.radius(DaylightTheme.Radius.MEDIUM)));
        scroll.setClipToOutline(true);
        scroll.setElevation(Space.px(a, 6));
        sheet.addView(head(title));
        scroll.addView(sheet);
        int shorter = Math.min(stage.getWidth(), stage.getHeight());
        int width = Math.min(Space.px(a, 640), (int) (shorter * 0.92f));
        FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(width, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.CENTER);
        overlay.addView(scroll, lp);
        touched();
    }

    /** The sheet's head: its title and Close. */
    private LinearLayout head(String title) {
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
        return head;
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
        if (inline != null) {
            inline.removeAllViews();
            inline.setVisibility(View.GONE);
            Runnable c = inlineClosed;
            inline = null;
            inlineClosed = null;
            if (c != null) ui.post(c);
        }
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
            if (done != null) ui.post(() -> { if (up()) done.run(); });
        });
    }

    // ── the pad ──────────────────────────────────────────────────────────────

    /** The pad, then Who's there. */
    void openPad() { openPad(this::openWho); }

    /** The pad; a right code runs {@code onOpen} (on the main thread, the sheet still up). */
    void openPad(Runnable onOpen) {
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
                if (!up()) return;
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
                                case "open": onOpen.run(); break;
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
                else openSpaceFor(p);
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

    private void openSpaceFor(Roster.Person p) {
        later(() -> {
            String failed = actions.openSpace(p.id);
            return () -> {
                if (failed == null) close();
                else line("Not opened: " + failed, DaylightTheme.Type.BODY, theme.danger);
            };
        });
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

    private void hideKeyboard() {
        android.view.inputmethod.InputMethodManager imm =
                (android.view.inputmethod.InputMethodManager) a.getSystemService(android.content.Context.INPUT_METHOD_SERVICE);
        if (imm != null) imm.hideSoftInputFromWindow(stage.getWindowToken(), 0);
    }
}
