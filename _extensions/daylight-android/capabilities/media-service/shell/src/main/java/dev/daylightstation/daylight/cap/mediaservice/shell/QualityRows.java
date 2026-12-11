package dev.daylightstation.daylight.cap.mediaservice.shell;

import java.util.ArrayList;
import java.util.List;

/**
 * The quality sheet's rows (playback context plan 2, Task 16): Auto (with the item's best), each rung the item
 * announced, high to low, and Audio only when it offers it. The checked row is the item's quality (home's answer
 * or the person's pick); the heading's line says why it is that. Pure.
 */
final class QualityRows {
    private QualityRows() { }

    /** The Keep row's id: auto-adjust off for this play, back at the item's own quality (ContextQuality.keep). */
    static final String KEEP = "keep";
    /** Why the quality is lower after an automatic step down. */
    static final String STEPPED = "stepped down: slow connection";

    static final class Row {
        final String id, label, detail;
        final boolean checked;

        Row(String id, String label, String detail, boolean checked) {
            this.id = id;
            this.label = label;
            this.detail = detail;
            this.checked = checked;
        }
    }

    /** "720p", "Audio only", "Auto". */
    static String label(String id) {
        if (ContextQuality.AUDIO.equals(id)) return "Audio only";
        if (ContextQuality.AUTO.equals(id) || id == null || id.isEmpty()) return "Auto";
        return id + "p";
    }

    /** The rows for an item whose answer is {@code a} and whose quality is {@code decided}. Empty with no answer. */
    static List<Row> rows(ContextQuality.Answer a, String decided) {
        return rows(a, decided, null);
    }

    /**
     * As {@link #rows(ContextQuality.Answer, String)}; after an automatic step down ({@code keep} is the quality Keep
     * goes back to, else null) the first row is "Keep 720p".
     */
    static List<Row> rows(ContextQuality.Answer a, String decided, String keep) {
        List<Row> out = new ArrayList<>();
        if (a == null) return out;
        if (keep != null) out.add(new Row(KEEP, "Keep " + label(keep), "Stop stepping down for this video", false));
        String d = ContextQuality.qualityId(decided);
        if (d == null) d = ContextQuality.AUTO;
        out.add(new Row(ContextQuality.AUTO, "Auto", a.best.isEmpty() ? null : "Best: " + label(a.best), ContextQuality.AUTO.equals(d)));
        for (String id : ContextQuality.IDS) {
            if (ContextQuality.AUTO.equals(id) || ContextQuality.AUDIO.equals(id) || !a.options.contains(id)) continue;
            out.add(new Row(id, label(id), null, id.equals(d)));
        }
        if (a.options.contains(ContextQuality.AUDIO)) out.add(new Row(ContextQuality.AUDIO, "Audio only", "Sound with the art", ContextQuality.AUDIO.equals(d)));
        return out;
    }

    /** Why the item plays at its quality: from the answer's source, a ceiling first. "" when it is the default. */
    static String reason(ContextQuality.Answer a, dev.daylightstation.daylight.shellkit.Lexicon.Words words) {
        dev.daylightstation.daylight.shellkit.Lexicon.Words w = words == null ? dev.daylightstation.daylight.shellkit.Lexicon.of(dev.daylightstation.daylight.shellkit.Lexicon.Kind.UNKNOWN) : words;
        if (a == null) return "";
        if (a.capped) return "cellular limit";
        switch (a.source) {
            case "explicit": return "set for this play";
            case "remembered":
            case "rememberedDefault": return "set for " + w.thisCollection();
            case "intent": return "set for what you are doing";
            case "collection": return "household setting for " + w.thisCollection();
            case "library": return "household setting for this library";
            case "personClass": return "your default";
            default: return "";
        }
    }

    /** The More sheet's Quality row detail: "720p · cellular limit", "Auto". */
    static String summary(ContextQuality.Answer a, String decided, dev.daylightstation.daylight.shellkit.Lexicon.Words words) {
        String why = reason(a, words);
        String what = label(ContextQuality.qualityId(decided));
        return why.isEmpty() ? what : what + " · " + why;
    }
}
