package dev.daylightstation.daylight.cap.mediaservice.shell;

import org.json.JSONObject;

import java.util.concurrent.Executor;

/**
 * The speed an item plays at, from home's playback settings layer (playback-quality.md, "Playback
 * context"). On a new item the last speed home gave for its collection applies at once (the
 * {@link Cache}); home is then asked off the main thread, and its answer applies when the item is
 * still the one playing and the listener has not chosen a speed since. A speed the listener
 * chooses is posted to home as that collection's choice.
 *
 * <p>When home does not answer (offline, a home without the route) or does not save a choice,
 * the phone behaves as it did before the layer: the speed memory on this phone ({@link Local},
 * LongForm's rules) decides, and a choice is kept there. Those local keys are what
 * LocalSpeedMigration hands to home, then deletes.
 *
 * <p>Pure: home, the cache, the local memory, the player and the threads are ports. Main-thread
 * methods: {@link #onItem} and {@link #onSpeedChanged}.
 */
final class ContextSpeed {
    /** What the phone knows of the item playing. {@code key} is its local collection key (LongForm.speedKey, "video:" before it for a video). */
    static final class Item {
        final String contentId, listId, key;
        final boolean longForm, video;

        Item(String contentId, String listId, String key, boolean longForm, boolean video) {
            this.contentId = contentId == null ? "" : contentId;
            this.listId = listId == null ? "" : listId;
            this.key = key == null ? "" : key;
            this.longForm = longForm;
            this.video = video;
        }

        boolean same(Item o) {
            return o != null && contentId.equals(o.contentId) && listId.equals(o.listId) && key.equals(o.key)
                    && longForm == o.longForm && video == o.video;
        }
    }

    /** Home's answer for an item. */
    static final class Answer {
        final float rate;
        final String rateSource, collectionKey, contentClass;

        Answer(float rate, String rateSource, String collectionKey, String contentClass) {
            this.rate = rate;
            this.rateSource = rateSource == null ? "" : rateSource;
            this.collectionKey = collectionKey == null ? "" : collectionKey;
            this.contentClass = contentClass == null ? "" : contentClass;
        }

        /**
         * The payload's reply (op playback-settings); null when it is not an answer (no home, no route,
         * no rate), or home did not find the item (its answer is then the household's generic one).
         */
        static Answer parse(String reply) {
            try {
                JSONObject o = new JSONObject(reply);
                if (!o.optBoolean("ok", false) || !o.has("rate") || !o.optBoolean("resolved", true)) return null;
                double rate = o.optDouble("rate", Double.NaN);
                if (Double.isNaN(rate) || rate < LongForm.MIN_SPEED || rate > LongForm.MAX_SPEED) return null;
                return new Answer((float) rate, o.optString("rateSource", ""), o.optString("collectionKey", ""), o.optString("contentClass", ""));
            } catch (Exception notJson) {
                return null;
            }
        }
    }

    /** What became of a posted choice. */
    enum Saved {
        /** Home remembers it. */
        SAVED,
        /** Home answered and did not save it (no person for this phone, an item it cannot find). */
        REFUSED,
        /** Home did not answer: offline, or a home without the route. */
        NO_ANSWER;

        /** The payload's reply (op playback-choice). */
        static Saved parse(String reply) {
            try {
                JSONObject o = new JSONObject(reply);
                if (!o.optBoolean("ok", false)) return NO_ANSWER;
                return o.optBoolean("saved", false) ? SAVED : REFUSED;
            } catch (Exception notJson) {
                return NO_ANSWER;
            }
        }
    }

    /** Home's settings layer. Blocking, called off the main thread; never throws. */
    interface SettingsSource {
        /** Home's answer for this item, or null when there is none. */
        Answer resolve(Item item);
        /** Posts a choice; {@code scope} is "collection" or "class". */
        Saved choose(Item item, String scope, float rate);
    }

    /** The last rate home gave per local collection key. Written only from home's answers. */
    interface Cache {
        Float get(String key);
        void put(String key, float rate);
        void remove(String key);
    }

    /** The speed memory on this phone from before the layer: "speed:" + key, and LongForm.DEFAULT_KEY. */
    interface Local extends LongForm.SpeedMemory {
        boolean has(String key);
        void remove(String key);
    }

    /** The player's speed. */
    interface Speed {
        float current();
        void set(float rate);
    }

    private final SettingsSource source;
    private final Cache cache;
    private final Local local;
    private final Speed speed;
    private final Executor io, main;

    private Item current;
    /** Counts items: an answer for an earlier one is stale. */
    private int generation;
    /** The generation in which the listener last chose a speed: home's answer does not undo it. */
    private int chosenIn = -1;
    private float decided = 1f;
    private boolean applying;
    /** The speed this set last: its own change, heard back later, is not a choice. */
    private float applied = 1f;

    ContextSpeed(SettingsSource source, Cache cache, Local local, Speed speed, Executor io, Executor main) {
        this.source = source;
        this.cache = cache;
        this.local = local;
        this.speed = speed;
        this.io = io;
        this.main = main;
    }

    /** The item playing is {@code item} (an item transition, or the timeline settling): its speed. */
    void onItem(Item item) {
        if (item == null) { current = null; generation++; return; }
        if (item.same(current)) { set(decided); return; }
        current = item;
        final int asked = ++generation;
        decided = immediate(item);
        set(decided);
        io.execute(() -> {
            Answer answer = source.resolve(item);
            if (answer == null) return;
            float rate = settle(item, answer);
            if (!item.key.isEmpty()) cache.put(item.key, rate);
            main.execute(() -> {
                if (asked != generation || chosenIn == asked) return;
                decided = rate;
                set(rate);
            });
        });
    }

    /** The rate home's answer comes to for this item, after LocalSpeedMigration. Off the main thread. */
    private float settle(Item item, Answer answer) {
        return LocalSpeedMigration.settle(item, answer, source, local);
    }

    /** What applies before home answers: home's last rate for the collection, else this phone's memory. */
    private float immediate(Item item) {
        Float cached = item.key.isEmpty() ? null : cache.get(item.key);
        if (cached != null) return LongForm.clampSpeed(cached);
        return item.video ? LongForm.speedForVideo(item.key, local) : LongForm.speedFor(item.longForm, item.key, local);
    }

    /** The player's speed changed. Not this policy's own change: the listener chose it. */
    void onSpeedChanged(float s) {
        if (applying || Math.abs(s - applied) < 0.001f) return;
        applied = s;
        decided = s;
        chosenIn = generation;
        final Item item = current;
        if (item == null) return;
        io.execute(() -> record(item, s, source, cache, local));
    }

    /**
     * A speed the listener chose for {@code item}'s collection: posted to home; kept on this phone
     * (as before the layer) only when home did not save it. Off the main thread.
     */
    static Saved record(Item item, float rate, SettingsSource source, Cache cache, Local local) {
        float s = LongForm.clampSpeed(rate);
        Saved saved = source.choose(item, "collection", s);
        if (saved == Saved.SAVED) {
            if (!item.key.isEmpty()) cache.put(item.key, s);
        } else {
            // Home's last answer for this collection is no longer what the listener wants.
            if (!item.key.isEmpty()) cache.remove(item.key);
            if (item.video) LongForm.rememberVideo(item.key, s, local);
            else if (item.longForm) LongForm.remember(item.key, s, local);
        }
        return saved;
    }

    private void set(float want) {
        // What the player plays at now is this policy's, set or already there: hearing it back is not a choice.
        applied = want;
        if (Math.abs(speed.current() - want) < 0.001f) return;
        applying = true;
        try { speed.set(want); } finally { applying = false; }
    }
}
