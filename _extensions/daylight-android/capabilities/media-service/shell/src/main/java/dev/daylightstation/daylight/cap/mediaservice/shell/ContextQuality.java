package dev.daylightstation.daylight.cap.mediaservice.shell;

import java.util.Arrays;
import java.util.Collections;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.Executor;

/**
 * The quality an item plays at, from home's playback settings layer (playback context plan 2,
 * Phase B; the sibling of {@link ContextSpeed}). On a new item the last quality home gave for its
 * collection applies at once (the {@link Cache}); home is then asked off the main thread, and its
 * answer applies when the item is still the one playing and nothing has been chosen or stepped
 * since. A quality the person picks on the sheet applies now and is posted to home as that
 * collection's choice ({@code scope: "collection"}).
 *
 * <p>Applying means asking {@link Swap} for the item at that quality, at the position playing (the
 * service builds the MediaItem); nothing is swapped when the item already plays at it.
 *
 * <p>An automatic step ({@link #autoStep}, Phase C) applies for this play only: never posted,
 * never cached, and the item's resolved quality stays home's.
 *
 * <p>When home does not answer (offline, 404), the cached quality holds, else {@code auto}.
 *
 * <p>Pure: home, the cache, the player and the threads are ports. Main-thread methods:
 * {@link #onItem}, {@link #pick}, {@link #autoStep}.
 */
final class ContextQuality {
    static final String AUTO = "auto";
    static final String AUDIO = "audio";
    /** The ladder's ids (shared/contracts/media/playbackQuality.mjs QUALITY_IDS), with auto. */
    static final List<String> IDS = Collections.unmodifiableList(Arrays.asList(
            AUTO, "2160", "1440", "1080", "720", "480", "360", "240", AUDIO));

    /** A quality id ("240p" is "240"), or null when it is not one. */
    static String qualityId(String value) {
        if (value == null) return null;
        String s = value.trim().toLowerCase(Locale.ROOT);
        if (s.endsWith("p")) s = s.substring(0, s.length() - 1);
        return IDS.contains(s) ? s : null;
    }

    /**
     * Home's quality answer for an item. The seam to the payload's parsed settings answer
     * (PlaybackSettingsApi.Resolved, Task 12): the wiring maps that answer onto this.
     */
    static final class Answer {
        /** The resolved quality id ("720", "auto", "audio"). */
        final String quality;
        /** Where it came from ("collection", "class", "ceiling", ...); informational. */
        final String source;
        /** "off", "down" or "both". */
        final String autoAdjust;
        /** The announced quality ids for the item. */
        final List<String> options;

        Answer(String quality, String source, String autoAdjust, List<String> options) {
            String q = qualityId(quality);
            this.quality = q == null ? AUTO : q;
            this.source = source == null ? "" : source;
            this.autoAdjust = autoAdjust == null || autoAdjust.isEmpty() ? "down" : autoAdjust;
            this.options = options == null ? Collections.<String>emptyList() : Collections.unmodifiableList(options);
        }
    }

    /** Home's settings layer for quality. Blocking, called off the main thread; never throws. */
    interface SettingsSource {
        /** Home's answer for this item, or null when there is none. */
        Answer resolve(ContextSpeed.Item item);
        /** Posts a choice; {@code scope} is "collection". */
        ContextSpeed.Saved choose(ContextSpeed.Item item, String scope, String quality);
    }

    /** The last quality per local collection key: home's answers, and the person's picks. */
    interface Cache {
        String get(String key);
        void put(String key, String quality);
        void remove(String key);
    }

    /** Plays the current item at {@code quality} from {@code atMs} (QueueController.replaceNow). */
    interface Swap {
        void to(String quality, long atMs);
    }

    /** The item playing. */
    interface Playing {
        /** The quality tag of the MediaItem playing ("auto" for the answer's own URL). */
        String quality();
        long positionMs();
    }

    private final SettingsSource source;
    private final Cache cache;
    private final Swap swap;
    private final Playing playing;
    /** Its own single-thread executor, as ContextSpeed's: answers and choices in the order made. */
    private final Executor work;
    private final Executor main;

    private ContextSpeed.Item current;
    /** Counts items: an answer for an earlier one is stale. Read on the work thread. */
    private volatile int generation;
    /** The generation in which the person picked, or an automatic step was taken: home's answer does not undo it. */
    private volatile int overriddenIn = -1;
    /** The item's quality: home's answer, the cache's, or the person's pick. Not an automatic step. */
    private String decided = AUTO;
    /** Home's answer for the item playing, once it has come. */
    private Answer answer;

    ContextQuality(SettingsSource source, Cache cache, Swap swap, Playing playing, Executor work, Executor main) {
        this.source = source;
        this.cache = cache;
        this.swap = swap;
        this.playing = playing;
        this.work = work;
        this.main = main;
    }

    /** The item's quality (not an automatic step's). */
    String decided() { return decided; }

    /** What plays now, an automatic step included. */
    String playing() { return playing.quality(); }

    /** Home's answer for the item playing (autoAdjust, options, the resolved quality), or null. */
    Answer answer() { return answer; }

    /** The quality an item would start at before home answers: for the next item's pre-swap. */
    String cachedFor(ContextSpeed.Item item) {
        String q = item == null || item.key.isEmpty() ? null : qualityId(cache.get(item.key));
        return q == null ? AUTO : q;
    }

    /** The item playing is {@code item}: its quality. */
    void onItem(ContextSpeed.Item item) {
        if (item != null && item.same(current)) return;
        if (item == null) { current = null; answer = null; generation++; return; }
        current = item;
        answer = null;
        final int asked = ++generation;
        decided = cachedFor(item);
        apply(decided);
        work.execute(() -> {
            Answer a = source.resolve(item);
            if (a == null || asked != generation) return;
            if (overriddenIn != asked && !item.key.isEmpty()) cache.put(item.key, a.quality);
            main.execute(() -> {
                if (asked != generation) return;
                answer = a;
                if (overriddenIn == asked) return;
                decided = a.quality;
                apply(a.quality);
            });
        });
    }

    /** The person picked {@code value} on the quality sheet: applied now, posted as the collection's choice. */
    void pick(String value) {
        final String q = qualityId(value);
        final ContextSpeed.Item item = current;
        if (q == null || item == null) return;
        overriddenIn = generation;
        decided = q;
        apply(q);
        work.execute(() -> {
            source.choose(item, "collection", q);
            // Kept here whether or not home saved it: with no answer, this phone's last pick is the best guess.
            if (!item.key.isEmpty()) cache.put(item.key, q);
        });
    }

    /** An automatic step (Phase C): this play only. Never posted, never cached. */
    void autoStep(String value) {
        final String q = qualityId(value);
        if (q == null || current == null) return;
        overriddenIn = generation;
        apply(q);
    }

    private void apply(String q) {
        if (q.equals(qualityId(playing.quality()))) return;
        swap.to(q, playing.positionMs());
    }
}
