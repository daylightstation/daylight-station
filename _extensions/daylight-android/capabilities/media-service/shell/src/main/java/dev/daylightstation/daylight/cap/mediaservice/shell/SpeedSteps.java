package dev.daylightstation.daylight.cap.mediaservice.shell;

/**
 * The speed control's presets and its scope line (SpeedControl, phone 376: one control, one line). Pure.
 */
final class SpeedSteps {
    private SpeedSteps() { }

    /** The notches: 1× ("Normal"), 1.25×, 1.5×, 1.75×, 2×. */
    static final float[] PRESETS = { 1f, 1.25f, 1.5f, 1.75f, 2f };

    /** What the chosen speed is remembered for: a long item's book or series, or one video. */
    enum Scope { NONE, BOOK, VIDEO }

    /**
     * The speed sheet's one scope line, from the lexicon (phone 376: the sheet said "this poem collection" in one
     * line and "this book" in another): "Remembered for this poem collection" for a long item's collection,
     * "Remembered for this episode" for one video; "" when nothing keeps it.
     */
    static String scopeLine(Scope scope, dev.daylightstation.daylight.shellkit.Lexicon.Words words) {
        dev.daylightstation.daylight.shellkit.Lexicon.Words w = words == null ? dev.daylightstation.daylight.shellkit.Lexicon.of(dev.daylightstation.daylight.shellkit.Lexicon.Kind.UNKNOWN) : words;
        if (scope == Scope.BOOK) return w.scoped("Remembered");
        if (scope == Scope.VIDEO) return w.scopedItem("Remembered");
        return "";
    }
}
