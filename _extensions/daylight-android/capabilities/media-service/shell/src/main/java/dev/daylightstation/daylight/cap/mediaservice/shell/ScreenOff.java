package dev.daylightstation.daylight.cap.mediaservice.shell;

/**
 * A screen that reports it is off (after "Turn off Office Screen", or otherwise), the approved frame's off state:
 * the context block stays, and in place of the transport two actions, <b>Resume on this phone</b> (the item
 * here, at the screen's last reported place and rate) and <b>Choose device</b> (the target picker). Only when
 * what was last on that screen is known ({@link Place}, kept while it played); otherwise the start panel's
 * off rows stand. Pure.
 */
final class ScreenOff {
    static final String RESUME = "Resume on this phone";
    static final String CHOOSE = "Choose device";

    private ScreenOff() { }

    /** What a screen last reported playing: kept while it plays, read when it is off. */
    static final class Place {
        final String target, contentId, title, art, textKind;
        final boolean video, longForm;
        final long positionMs;
        /** The rate it reported; 0 or less when it never did. */
        final float rate;

        Place(String target, String contentId, String title, String art, boolean video, boolean longForm, String textKind,
              long positionMs, float rate) {
            this.target = target == null ? "" : target;
            this.contentId = contentId == null ? "" : contentId;
            this.title = title == null ? "" : title;
            this.art = art == null ? "" : art;
            this.video = video;
            this.longForm = longForm;
            this.textKind = textKind == null ? "" : textKind;
            this.positionMs = Math.max(0, positionMs);
            this.rate = rate;
        }

        /** The play request for this phone: the item's own (a text item under its canonical leaf, as the hand-back). */
        String playId() {
            String hand = TextStage.Rules.handBackId(contentId, textKind);
            return hand != null ? hand : "p:" + contentId;
        }

        /** The rate to play at here: the screen's reported rate, or -1 (the course's own applies). */
        float rateHere() { return rate > 0 ? rate : -1f; }
    }

    static boolean off(String reach) { return "OFF".equals(reach) || "NOT_ON".equals(reach); }

    /** The two actions show: a screen target that reports off, and what was last on that screen is known. */
    static boolean showsActions(boolean remote, String reach, Place last, String target) {
        return remote && off(reach) && last != null && !last.contentId.isEmpty() && last.target.equals(target);
    }

    /** The status line in that state. */
    static String line(String screen) { return screen + " is off"; }
}
