package dev.daylightstation.daylight.cap.mediaservice.shell;

import static org.junit.Assert.*;

import java.util.Arrays;
import java.util.List;

import org.junit.Test;

/** The quality sheet's rows (playback context plan 2, Task 16). */
public class QualityRowsTest {
    static ContextQuality.Answer answer(String q, String source, boolean capped, String... options) {
        return new ContextQuality.Answer(q, source, "down", Arrays.asList(options), null, "", capped);
    }

    static String labels(List<QualityRows.Row> rows) {
        StringBuilder b = new StringBuilder();
        for (QualityRows.Row r : rows) b.append(b.length() == 0 ? "" : "|").append(r.label).append(r.checked ? "*" : "");
        return b.toString();
    }

    @Test public void autoWithTheBest_thenEachRung_thenAudioOnly() {
        List<QualityRows.Row> rows = QualityRows.rows(answer("auto", "class", false, "auto", "1080", "720", "480", "360", "240", "audio"), "auto");
        assertEquals("Auto*|1080p|720p|480p|360p|240p|Audio only", labels(rows));
        assertEquals("Best: 1080p", rows.get(0).detail);
        assertEquals("240", rows.get(5).id);
        assertEquals("audio", rows.get(6).id);
    }

    @Test public void theCheckedRowIsThePick() {
        assertEquals("Auto|720p|480p*|Audio only",
                labels(QualityRows.rows(answer("auto", "class", false, "auto", "720", "480", "audio"), "480")));
        assertEquals("Auto|720p|480p|Audio only*",
                labels(QualityRows.rows(answer("auto", "class", false, "auto", "720", "480", "audio"), "audio")));
    }

    @Test public void a720pItemShowsNo1080_andNoAudioRowWhenItOffersNone() {
        assertEquals("Auto*|720p|480p", labels(QualityRows.rows(answer("auto", "class", false, "auto", "720", "480"), "auto")));
        assertEquals("Best: 720p", QualityRows.rows(answer("auto", "class", false, "auto", "720", "480"), "auto").get(0).detail);
    }

    @Test public void theReasonComesFromTheSource_aCeilingFirst() {
        assertEquals("set for this course", QualityRows.reason(answer("480", "remembered", false), dev.daylightstation.daylight.shellkit.Lexicon.of(dev.daylightstation.daylight.shellkit.Lexicon.Kind.COURSE)));
        assertEquals("set for this course", QualityRows.reason(answer("480", "rememberedDefault", false), dev.daylightstation.daylight.shellkit.Lexicon.of(dev.daylightstation.daylight.shellkit.Lexicon.Kind.COURSE)));
        assertEquals("set for this album", QualityRows.reason(answer("480", "remembered", false), dev.daylightstation.daylight.shellkit.Lexicon.of(dev.daylightstation.daylight.shellkit.Lexicon.Kind.ALBUM)));
        assertEquals("household setting for this show", QualityRows.reason(answer("480", "collection", false), dev.daylightstation.daylight.shellkit.Lexicon.of(dev.daylightstation.daylight.shellkit.Lexicon.Kind.SHOW)));
        assertEquals("cellular limit", QualityRows.reason(answer("720", "class", true), dev.daylightstation.daylight.shellkit.Lexicon.of(dev.daylightstation.daylight.shellkit.Lexicon.Kind.COURSE)));
        assertEquals("", QualityRows.reason(answer("auto", "class", false), dev.daylightstation.daylight.shellkit.Lexicon.of(dev.daylightstation.daylight.shellkit.Lexicon.Kind.COURSE)));
        assertEquals("720p · cellular limit", QualityRows.summary(answer("720", "class", true), "720", dev.daylightstation.daylight.shellkit.Lexicon.of(dev.daylightstation.daylight.shellkit.Lexicon.Kind.SHOW)));
        assertEquals("Auto", QualityRows.summary(answer("auto", "class", false), "auto", dev.daylightstation.daylight.shellkit.Lexicon.of(dev.daylightstation.daylight.shellkit.Lexicon.Kind.SHOW)));
    }

    @Test public void noAnswerIsNoRows() {
        assertTrue(QualityRows.rows(null, "auto").isEmpty());
    }

    @Test public void afterAStepDownTheFirstRowIsKeep() {
        List<QualityRows.Row> rows = QualityRows.rows(answer("720", "class", false, "auto", "1080", "720", "480"), "720", "720");
        assertEquals("keep", rows.get(0).id);
        assertEquals("Keep 720p", rows.get(0).label);
        assertEquals("Keep 720p|Auto|1080p|720p*|480p", labels(rows));
        assertEquals("stepped down: slow connection", QualityRows.STEPPED);
    }
}
