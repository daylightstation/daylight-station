package net.kckern.daylight.shellkit;

import android.app.Activity;
import android.view.View;
import android.widget.LinearLayout;

/**
 * The one mini player (ops:docs/superpowers/specs/2026-11-26-phone-lookup-and-browse.md §11),
 * at the bottom of every browse screen: the home's tabs, Search, the Library and its levels,
 * every detail page, On this phone. Not on Now playing (it is the expanded player) nor on
 * the capture screens.
 *
 * <p>It stacks one rail (MiniPlayerRail) per slot of NowPlayingNote, which is the one record
 * of what plays where: this phone on top, the screen or speaker the phone is remote for under
 * it. Each rail draws and acts on its own slot only, so with both playing there are two live
 * rails, and with one, one. The stack takes no room when nothing is loaded.
 *
 * <p>A screen adds {@link #view()} as the last child of its vertical root (so its list ends
 * above the stack) and calls {@link #start()}/{@link #stop()} from onStart/onStop and
 * {@link #release()} from onDestroy.
 */
public final class MiniPlayer {
    static final String NOW_PLAYING = "net.kckern.daylight.cap.mediaservice.shell.NowPlayingActivity";

    /** The extra that makes Now playing open its target picker (Play on…); NowPlayingActivity reads it. */
    public static final String EXTRA_PICKER = "np.picker";

    /** The mini player's view tag: a line drawn over the screen (a keep in progress) sits above it. */
    public static final String VIEW_TAG = "daylight.miniPlayer";

    private final Activity activity;
    private final LinearLayout stack;
    private final MiniPlayerRail[] rails;

    public static MiniPlayer attach(Activity a, String screen) { return new MiniPlayer(a, screen); }

    private MiniPlayer(Activity a, String screen) {
        activity = a;
        stack = new LinearLayout(a);
        stack.setOrientation(LinearLayout.VERTICAL);
        stack.setTag(VIEW_TAG);
        NowPlayingNote.Slot[] slots = NowPlayingNote.Slot.values();
        rails = new MiniPlayerRail[slots.length];
        for (int i = 0; i < slots.length; i++) {
            rails[i] = new MiniPlayerRail(a, screen, slots[i]);
            stack.addView(rails[i].view(), new LinearLayout.LayoutParams(-1, -2));
        }
    }

    /** The stack, to add as the last child of the screen's vertical root. */
    public View view() { return stack; }

    public void start() {
        // A paused item the service let go of (stopped in the background) comes back: the rail follows its report.
        if (MiniPlayerState.wake(NowPlayingNote.in(NowPlayingNote.Slot.LOCAL), ShellStart.savedQueue(activity))) {
            ShellStart.wakeSavedQueue(activity);
        }
        for (MiniPlayerRail r : rails) r.start();
    }

    public void stop() { for (MiniPlayerRail r : rails) r.stop(); }

    /** Call from the screen's onDestroy. */
    public void release() { for (MiniPlayerRail r : rails) r.release(); }
}
