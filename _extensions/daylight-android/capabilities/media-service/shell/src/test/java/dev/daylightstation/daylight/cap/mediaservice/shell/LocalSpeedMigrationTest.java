package dev.daylightstation.daylight.cap.mediaservice.shell;

import static org.junit.Assert.*;

import java.util.Arrays;
import java.util.Collections;

import org.junit.Test;

/** The phone's remembered speeds handed to home's settings layer, then forgotten here (playback context plan, Task 16). */
public class LocalSpeedMigrationTest {
    final ContextSpeedTest.Home home = new ContextSpeedTest.Home();
    final ContextSpeedTest.Prefs prefs = new ContextSpeedTest.Prefs();

    static final ContextSpeed.Item EPISODE = new ContextSpeed.Item("plex:501", "", "album:a course", true, false);

    static ContextSpeed.Answer answer(float rate, String source, String contentClass) {
        return new ContextSpeed.Answer(rate, source, "plex:500", contentClass);
    }

    @Test public void aCollectionsSpeedIsPostedOnceAppliedAndRemoved() {
        prefs.put("speed:album:a course", 1.5f);
        float rate = LocalSpeedMigration.settle(EPISODE, answer(1f, "class", "spoken"), home, prefs);
        assertEquals(1.5f, rate, 0);
        assertEquals(Arrays.asList("plex:501 collection 1.5×"), home.posts);
        assertFalse(prefs.has("speed:album:a course"));
        // Home remembers it now: the next play posts nothing.
        assertEquals(1.5f, LocalSpeedMigration.settle(EPISODE, answer(1.5f, "remembered", "spoken"), home, prefs), 0);
        assertEquals(1, home.posts.size());
    }

    @Test public void aVideosKeyIsItsOwn() {
        prefs.put("speed:video:album:a show", 1.25f);
        ContextSpeed.Item film = new ContextSpeed.Item("plex:800", "", "video:album:a show", false, true);
        assertEquals(1.25f, LocalSpeedMigration.settle(film, answer(1f, "personClass", "screen"), home, prefs), 0);
        assertEquals(Arrays.asList("plex:800 collection 1.25×"), home.posts);
        assertFalse(prefs.has("speed:video:album:a show"));
    }

    @Test public void aKeyIsLeftAloneWhenHomeAlreadyRemembersASpeed() {
        prefs.put("speed:album:a course", 1.5f);
        assertEquals(2f, LocalSpeedMigration.settle(EPISODE, answer(2f, "remembered", "spoken"), home, prefs), 0);
        assertEquals(2f, LocalSpeedMigration.settle(EPISODE, answer(2f, "rememberedDefault", "spoken"), home, prefs), 0);
        assertEquals(Collections.emptyList(), home.posts);
        assertTrue(prefs.has("speed:album:a course"));
    }

    @Test public void aKeyHomeDidNotSaveStaysAndStillApplies() {
        home.saving = ContextSpeed.Saved.REFUSED;
        prefs.put("speed:album:a course", 1.5f);
        assertEquals(1.5f, LocalSpeedMigration.settle(EPISODE, answer(1f, "class", "spoken"), home, prefs), 0);
        assertTrue(prefs.has("speed:album:a course"));
    }

    @Test public void theLongFormDefaultIsPostedOnceAsTheSpokenClassDefault() {
        prefs.put(LongForm.DEFAULT_KEY, 1.3f);
        ContextSpeed.Item lecture = new ContextSpeed.Item("plex:601", "", "album:a new course", true, false);
        assertEquals("it is the class default now", 1.3f,
                LocalSpeedMigration.settle(lecture, answer(1f, "class", "spoken"), home, prefs), 0);
        assertEquals(1.3f, LocalSpeedMigration.settle(lecture, answer(1.3f, "personClass", "spoken"), home, prefs), 0);
        assertEquals(Arrays.asList("plex:601 class 1.3×"), home.posts);
        assertFalse(prefs.has(LongForm.DEFAULT_KEY));
    }

    @Test public void theLongFormDefaultWaitsForASpokenItemAndIsNeverAVideos() {
        prefs.put(LongForm.DEFAULT_KEY, 1.3f);
        LocalSpeedMigration.settle(new ContextSpeed.Item("plex:900", "", "album:a record", false, false), answer(1f, "class", "music"), home, prefs);
        LocalSpeedMigration.settle(new ContextSpeed.Item("plex:800", "", "video:album:a show", false, true), answer(1f, "class", "spoken"), home, prefs);
        assertEquals(Collections.emptyList(), home.posts);
        assertTrue(prefs.has(LongForm.DEFAULT_KEY));
    }

    @Test public void aLongFormDefaultOf1IsForgottenWithoutAPost() {
        prefs.put(LongForm.DEFAULT_KEY, 1f);
        LocalSpeedMigration.settle(EPISODE, answer(1f, "class", "spoken"), home, prefs);
        assertEquals(Collections.emptyList(), home.posts);
        assertFalse(prefs.has(LongForm.DEFAULT_KEY));
    }

    @Test public void theSessionMigratesOnHomesAnswer() {
        ContextSpeedTest.MapCache cache = new ContextSpeedTest.MapCache();
        ContextSpeedTest.Player player = new ContextSpeedTest.Player();
        ContextSpeedTest.Queue io = new ContextSpeedTest.Queue(), main = new ContextSpeedTest.Queue();
        ContextSpeed speed = new ContextSpeed(home, cache, prefs, player, io, main);
        prefs.put("speed:album:a course", 1.5f);
        home.answer = answer(1f, "class", "spoken");
        speed.onItem(EPISODE);
        io.drain();
        main.drain();
        assertEquals(1.5f, player.now, 0);
        assertEquals(1.5f, cache.get("album:a course"), 0);
        assertFalse(prefs.has("speed:album:a course"));
    }
}
