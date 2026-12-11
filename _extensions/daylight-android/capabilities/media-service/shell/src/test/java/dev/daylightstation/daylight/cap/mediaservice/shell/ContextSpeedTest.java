package dev.daylightstation.daylight.cap.mediaservice.shell;

import static org.junit.Assert.*;

import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

import org.junit.Test;

/** The item's speed from home's settings layer (playback context plan, Task 15), with home faked. */
public class ContextSpeedTest {
    /** Runs what was queued only when told: the io thread and the main thread, one step at a time. */
    static final class Queue implements java.util.concurrent.Executor {
        final ArrayDeque<Runnable> jobs = new ArrayDeque<>();
        @Override public void execute(Runnable r) { jobs.add(r); }
        void drain() { while (!jobs.isEmpty()) jobs.poll().run(); }
    }

    static final class Home implements ContextSpeed.SettingsSource {
        /** Null is no answer (offline, a home without the route). */
        ContextSpeed.Answer answer;
        ContextSpeed.Saved saving = ContextSpeed.Saved.SAVED;
        final List<String> posts = new ArrayList<>();
        int asked;
        @Override public ContextSpeed.Answer resolve(ContextSpeed.Item item) { asked++; return answer; }
        @Override public ContextSpeed.Saved choose(ContextSpeed.Item item, String scope, float rate) {
            posts.add(item.contentId + " " + scope + " " + LongForm.speedLabel(rate));
            return saving;
        }
    }

    static final class MapCache implements ContextSpeed.Cache {
        final Map<String, Float> m = new HashMap<>();
        @Override public Float get(String key) { return m.get(key); }
        @Override public void put(String key, float rate) { m.put(key, rate); }
        @Override public void remove(String key) { m.remove(key); }
    }

    static final class Prefs implements ContextSpeed.Local {
        final Map<String, Float> m = new HashMap<>();
        @Override public float get(String key, float fallback) { return m.getOrDefault(key, fallback); }
        @Override public void put(String key, float speed) { m.put(key, speed); }
        @Override public boolean has(String key) { return m.containsKey(key); }
        @Override public void remove(String key) { m.remove(key); }
    }

    /** The player: what it plays at, and every speed set on it. */
    static final class Player implements ContextSpeed.Speed {
        float now = 1f;
        final List<Float> sets = new ArrayList<>();
        @Override public float current() { return now; }
        @Override public void set(float rate) { now = rate; sets.add(rate); }
    }

    final Home home = new Home();
    final MapCache cache = new MapCache();
    final Prefs prefs = new Prefs();
    final Player player = new Player();
    final Queue io = new Queue(), main = new Queue();
    final ContextSpeed speed = new ContextSpeed(home, cache, prefs, player, io, main);

    static ContextSpeed.Item episode(String id) { return new ContextSpeed.Item(id, "", "album:a course", true, false); }

    static ContextSpeed.Answer answer(float rate, String source) { return new ContextSpeed.Answer(rate, source, "plex:500", "spoken"); }

    void settle() { io.drain(); main.drain(); }

    @Test public void aCachedRateAppliesAtOnceBeforeHomeAnswers() {
        cache.put("album:a course", 1.5f);
        speed.onItem(episode("plex:501"));
        assertEquals(1.5f, player.now, 0);
        assertEquals("home not asked yet", 0, home.asked);
    }

    @Test public void homesRateReplacesTheCachedOneAndIsCached() {
        cache.put("album:a course", 1.5f);
        home.answer = answer(2f, "remembered");
        speed.onItem(episode("plex:501"));
        settle();
        assertEquals(2f, player.now, 0);
        assertEquals(2f, cache.get("album:a course"), 0);
    }

    @Test public void anAnswerForAnItemNoLongerPlayingIsIgnored() {
        home.answer = answer(2f, "remembered");
        speed.onItem(episode("plex:501"));
        io.drain();                                   // home answered for 501...
        home.answer = null;
        speed.onItem(new ContextSpeed.Item("plex:900", "", "album:a record", false, false));
        main.drain();                                 // ...after 900 started
        assertEquals(1f, player.now, 0);
    }

    @Test public void homesAnswerDoesNotUndoASpeedChosenSinceTheItemStarted() {
        home.answer = answer(1.2f, "class");
        speed.onItem(episode("plex:501"));
        player.now = 1.7f;
        speed.onSpeedChanged(1.7f);
        settle();
        assertEquals(1.7f, player.now, 0);
    }

    @Test public void aChosenSpeedIsPostedOnceAndItsEchoIsNotAnotherPost() {
        home.answer = answer(1.5f, "remembered");
        speed.onItem(episode("plex:501"));
        settle();
        speed.onSpeedChanged(1.5f);                   // the player telling of the policy's own change
        assertTrue(home.posts.isEmpty());
        player.now = 2f;
        speed.onSpeedChanged(2f);
        speed.onSpeedChanged(2f);
        settle();
        assertEquals(java.util.Arrays.asList("plex:501 collection 2×"), home.posts);
        assertEquals(2f, cache.get("album:a course"), 0);
        assertTrue("home saved it: nothing kept on the phone", prefs.m.isEmpty());
    }

    @Test public void aTimelineChangeForTheSameItemDoesNotAskHomeAgain() {
        home.answer = answer(1.5f, "remembered");
        speed.onItem(episode("plex:501"));
        settle();
        speed.onItem(episode("plex:501"));
        settle();
        assertEquals(1, home.asked);
        assertEquals(1.5f, player.now, 0);
    }

    @Test public void aSpeedTheItemAlreadyPlaysAtIsStillThePolicysOwn() {
        player.now = 1.5f;                            // left at 1.5 by an earlier item
        cache.put("album:a course", 1.5f);
        speed.onItem(episode("plex:501"));
        speed.onSpeedChanged(1.5f);
        settle();
        assertTrue(home.posts.isEmpty());
    }

    // ── a home without the route (404) or no network: the phone as it was ────

    @Test public void withNoAnswerTheCachedRateStays() {
        cache.put("album:a course", 1.5f);
        home.answer = null;
        speed.onItem(episode("plex:501"));
        settle();
        assertEquals(1.5f, player.now, 0);
        assertEquals(java.util.Arrays.asList(1.5f), player.sets);
    }

    @Test public void withNoAnswerAndNothingCachedThePhonesOwnMemoryDecides() {
        home.answer = null;
        prefs.put("speed:album:a course", 1.3f);
        speed.onItem(episode("plex:501"));
        settle();
        assertEquals(1.3f, player.now, 0);
        prefs.put(LongForm.DEFAULT_KEY, 1.2f);
        speed.onItem(new ContextSpeed.Item("plex:700", "", "album:another course", true, false));
        settle();
        assertEquals("a long item starts at the long-form default, as before", 1.2f, player.now, 0);
        speed.onItem(new ContextSpeed.Item("plex:900", "", "album:a record", false, false));
        settle();
        assertEquals("music at 1x, as before", 1f, player.now, 0);
    }

    @Test public void aChoiceHomeDidNotTakeIsKeptOnThePhoneAsBefore() {
        home.answer = null;
        home.saving = ContextSpeed.Saved.NO_ANSWER;
        cache.put("album:a course", 1.5f);
        speed.onItem(episode("plex:501"));
        settle();
        player.now = 2f;
        speed.onSpeedChanged(2f);
        settle();
        assertEquals(1, home.posts.size());
        assertEquals(2f, prefs.get("speed:album:a course", 0), 0);
        assertEquals(2f, prefs.get(LongForm.DEFAULT_KEY, 0), 0);
        assertNull("home's older rate no longer stands in for the choice", cache.get("album:a course"));
        speed.onItem(episode("plex:502"));
        settle();
        assertEquals("the next episode plays at the choice", 2f, player.now, 0);
    }

    @Test public void aVideoChoiceHomeDidNotTakeIsKeptForItsShowOnly() {
        home.saving = ContextSpeed.Saved.REFUSED;
        speed.onItem(new ContextSpeed.Item("plex:800", "", "video:album:a show", false, true));
        settle();
        player.now = 1.25f;
        speed.onSpeedChanged(1.25f);
        settle();
        assertEquals(1.25f, prefs.get("speed:video:album:a show", 0), 0);
        assertFalse(prefs.has(LongForm.DEFAULT_KEY));
    }

    @Test public void theReplyOfAHomeWithoutTheRouteIsNoAnswer() {
        assertNull(ContextSpeed.Answer.parse("{\"ok\":false,\"error\":\"not_found\"}"));
        assertNull(ContextSpeed.Answer.parse("not json"));
        assertNull("an item home could not find", ContextSpeed.Answer.parse("{\"ok\":true,\"rate\":1,\"resolved\":false}"));
        assertEquals(ContextSpeed.Saved.NO_ANSWER, ContextSpeed.Saved.parse("{\"ok\":false,\"error\":\"not_found\"}"));
        assertEquals(ContextSpeed.Saved.REFUSED, ContextSpeed.Saved.parse("{\"ok\":true,\"saved\":false,\"reason\":\"no-person\"}"));
        assertEquals(ContextSpeed.Saved.SAVED, ContextSpeed.Saved.parse("{\"ok\":true,\"saved\":true}"));
        ContextSpeed.Answer a = ContextSpeed.Answer.parse("{\"ok\":true,\"rate\":1.5,\"rateSource\":\"class\",\"contentClass\":\"spoken\"}");
        assertEquals(1.5f, a.rate, 0);
        assertEquals("class", a.rateSource);
    }
}
