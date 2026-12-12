package dev.daylightstation.daylight.cap.mediaservice.shell;

/**
 * Minimize/maximize (phone 381): Now playing collapsing into the mini player and growing back out of it, as one
 * continuous morph in Now playing's own window. Progress 0 is the full player, 1 the mini bar. Along it the cover
 * travels to the mini cover, the title to the mini title, the page's background shrinks into the bar's bounds, the
 * rest of the page fades early, and near the end the page and title fade to reveal the real mini bar drawn beneath
 * in the same place, so it never pops in. Geometry depends on progress only: the open runs the same frames backwards.
 * The card stays solid on the travelling page until it reaches the bar, its colour going from the page's to the
 * bar's fill, and the page shows only inside it, so the whole reads as one object shrinking (phone 382: a card the
 * page's own colour over a page of the same colour read as nothing, a cover and a title floating over home).
 * Pure: rects in px, no views.
 */
final class MiniMorph {
    /** Let go past this much of the way and the collapse completes; short of it, it springs back. */
    static final float COMPLETE_FRACTION = 0.30f;
    /** A downward fling this fast completes it from anywhere (DismissGesture's fling); one as fast upward cancels it. */
    static final float FLING_PX_S = DismissGesture.FLING_PX_S;
    /** The whole way, at animator scale 1. */
    static final long FULL_MS = 360;
    /**
     * A partial run never animates in less than this (unless the animator scale is 0): phone 382's release at 60 %
     * finished the last 40 % in 120 ms, which read as a jump.
     */
    static final long MIN_MS = 220;
    /** The rest of the page (header, controls, words) is gone by this progress. */
    static final float CONTENT_GONE = 0.4f;
    /** The card (the page's background) and the travelling cover fade over the last stretch, from here to 1, revealing the real bar. */
    static final float REVEAL_FROM = 0.85f;
    /**
     * The travelling title hands over to the real one before the card reveals it: gone between these (phone 382: a
     * ghost title sat over the bar, the copy's line box not the rail's).
     */
    static final float TITLE_FADE_FROM = 0.6f, TITLE_GONE = 0.85f;

    /** A rect, left/top/right/bottom in px. */
    static final class Box {
        final float l, t, r, b;
        Box(float l, float t, float r, float b) { this.l = l; this.t = t; this.r = r; this.b = b; }
        static Box of(int[] ltrb, int at) { return new Box(ltrb[at], ltrb[at + 1], ltrb[at + 2], ltrb[at + 3]); }
        float width() { return r - l; }
        float height() { return b - t; }
        Box lerp(Box to, float p) { return new Box(mix(l, to.l, p), mix(t, to.t, p), mix(r, to.r, p), mix(b, to.b, p)); }
        boolean near(Box o, float eps) {
            return Math.abs(l - o.l) <= eps && Math.abs(t - o.t) <= eps && Math.abs(r - o.r) <= eps && Math.abs(b - o.b) <= eps;
        }
        @Override public String toString() { return "[" + l + "," + t + "," + r + "," + b + "]"; }
    }

    /** One frame: where the cover, the page's background and the title are, and how visible each layer is. */
    static final class Frame {
        final Box cover, page, title;
        /** The page background's corner radius and the cover's, in px. */
        final float pageCorner, coverCorner;
        /** The rest of the page; the card and the travelling cover; the travelling title. */
        final float content, reveal, words;
        /** How far the card's colour has gone from the page's to the bar's fill (0..1). */
        final float fill;
        Frame(Box cover, Box page, Box title, float pageCorner, float coverCorner, float content, float reveal, float words, float fill) {
            this.cover = cover; this.page = page; this.title = title;
            this.pageCorner = pageCorner; this.coverCorner = coverCorner; this.content = content; this.reveal = reveal;
            this.words = words; this.fill = fill;
        }
    }

    final Box coverFrom, coverTo, pageFrom, barTo, titleFrom, titleTo;
    final float coverCornerFrom, coverCornerTo, barCorner, travelCorner;

    /**
     * @param travelCorner the page's corner radius halfway (it rounds as it leaves the edges and settles on the
     *                     bar's {@code barCorner} at the end)
     */
    MiniMorph(Box coverFrom, Box coverTo, Box pageFrom, Box barTo, Box titleFrom, Box titleTo,
              float coverCornerFrom, float coverCornerTo, float barCorner, float travelCorner) {
        this.travelCorner = travelCorner;
        this.coverFrom = coverFrom; this.coverTo = coverTo; this.pageFrom = pageFrom; this.barTo = barTo;
        this.titleFrom = titleFrom; this.titleTo = titleTo;
        this.coverCornerFrom = coverCornerFrom; this.coverCornerTo = coverCornerTo; this.barCorner = barCorner;
    }

    /** The frame at progress {@code p} (clamped to 0..1): linear in p, so a drag tracks the finger. */
    Frame at(float p) {
        float q = clamp(p);
        // The page's corners round as it leaves the window's edges (most halfway) and end on the bar's.
        float pageCorner = travelCorner * 4f * q * (1f - q) + Math.max(barCorner, 0) * q;
        return new Frame(coverFrom.lerp(coverTo, q), pageFrom.lerp(barTo, q), titleFrom.lerp(titleTo, q),
                pageCorner, mix(coverCornerFrom, coverCornerTo, q),
                1f - clamp(q / CONTENT_GONE), 1f - clamp((q - REVEAL_FROM) / (1f - REVEAL_FROM)),
                1f - clamp((q - TITLE_FADE_FROM) / (TITLE_GONE - TITLE_FADE_FROM)), q);
    }

    /** Progress for a finger {@code dy} px down: the page's top travels to the bar's top. */
    float progress(float dy) {
        float travel = barTo.t - pageFrom.t;
        return travel <= 0 ? 1f : clamp(dy / travel);
    }

    /** On letting go: complete the collapse (true) or spring back. A fast fling decides; otherwise 30 % of the way. */
    static boolean completes(float p, float velocityY) {
        if (velocityY >= FLING_PX_S) return true;
        if (velocityY <= -FLING_PX_S) return false;
        return p >= COMPLETE_FRACTION;
    }

    /** How long to run from {@code from} to {@code to}: its share of the whole, scaled by the animator scale; 0 at scale 0. */
    static long duration(float from, float to, float animatorScale) {
        if (animatorScale <= 0f) return 0;
        float share = Math.abs(clamp(to) - clamp(from));
        if (share == 0f) return 0;
        return Math.round(Math.max(MIN_MS, FULL_MS * share) * animatorScale);
    }

    /** Smoothstep, the time curve of a run (not of a drag): symmetric, so a reverse run is the same frames backwards. */
    static float eased(float t) {
        float x = clamp(t);
        return x * x * (3f - 2f * x);
    }

    /**
     * The mini bar when no rail has drawn yet (the first play): full width, {@code railPx} tall, its bottom at
     * {@code bottomPx}; its cover and title where MiniPlayerRail puts them.
     */
    static int[] estimatedBar(int widthPx, int bottomPx, float density) {
        int rail = Math.round(66 * density), top = bottomPx - rail;
        int coverL = Math.round(12 * density), coverT = top + Math.round(10 * density), cover = Math.round(44 * density);
        int titleL = coverL + cover + Math.round(12 * density), titleT = coverT + Math.round(2 * density);
        return new int[] { 0, top, widthPx, bottomPx, coverL, coverT, coverL + cover, coverT + cover,
                titleL, titleT, widthPx - Math.round(108 * density), titleT + Math.round(22 * density) };
    }

    static float clamp(float v) { return v < 0f ? 0f : (v > 1f ? 1f : v); }

    private static float mix(float a, float b, float p) { return a + (b - a) * p; }
}
