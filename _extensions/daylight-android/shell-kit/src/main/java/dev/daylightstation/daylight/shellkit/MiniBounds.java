package dev.daylightstation.daylight.shellkit;

import android.view.View;

import java.util.HashMap;
import java.util.Map;

/**
 * Where each mini player rail sits on the screen, for Now playing's minimize/maximize (the cover travels to the
 * rail's cover, the title to its title, the page shrinks into the bar). The rail records itself whenever it lays out;
 * Now playing reads its target's, else the last rail's. Screen coordinates in px, as {bar, cover, title}, each
 * {left, top, right, bottom}: twelve ints.
 */
public final class MiniBounds {
    private MiniBounds() { }

    /** The mini player's corner radius and its cover's, in dp (the bar is square-cornered; its cover is rounded 8). */
    public static final int BAR_CORNER_DP = 0, COVER_CORNER_DP = 8;
    /** A rail's height in dp: its 2 dp line, then 8 + 48 + 8 of row (MiniPlayerRail). */
    public static final int RAIL_DP = 66;

    private static final Map<String, int[]> BY_TARGET = new HashMap<>();
    private static int[] last;

    /** Records a full rail's bounds for {@code target}; a hidden or folded rail records nothing. */
    static synchronized void record(String target, View bar, View cover, View title) {
        if (target == null || target.isEmpty() || !bar.isShown() || bar.getWidth() == 0) return;
        int[] out = new int[12];
        put(out, 0, bar);
        put(out, 4, cover);
        put(out, 8, title);
        BY_TARGET.put(target, out);
        last = out;
    }

    private static void put(int[] out, int at, View v) {
        int[] xy = new int[2];
        v.getLocationOnScreen(xy);
        out[at] = xy[0];
        out[at + 1] = xy[1];
        out[at + 2] = xy[0] + v.getWidth();
        out[at + 3] = xy[1] + v.getHeight();
    }

    /** The rail of {@code target} as last laid out, else the last rail of any target; null when no rail has drawn. */
    public static synchronized int[] of(String target) {
        int[] mine = target == null ? null : BY_TARGET.get(target);
        int[] r = mine != null ? mine : last;
        return r == null ? null : r.clone();
    }
}
