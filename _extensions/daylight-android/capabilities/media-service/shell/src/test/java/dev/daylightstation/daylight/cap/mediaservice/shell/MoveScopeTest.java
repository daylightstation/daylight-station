package dev.daylightstation.daylight.cap.mediaservice.shell;

import static org.junit.Assert.*;

import org.json.JSONObject;
import org.junit.Test;

/** Move to…'s scope (phone 374): Whole queue by default, Just this <item> once; only with a list to choose from. */
public class MoveScopeTest {
    @Test public void theChoiceShowsOnlyForAListOfMoreThanOne() {
        assertTrue(QueueVerbs.scopeChoice("c:plex:100", 12));
        assertTrue(QueueVerbs.scopeChoice("p:plex:5|c:plex:100", 3));
        assertFalse("one item: nothing to choose", QueueVerbs.scopeChoice("c:plex:100", 1));
        assertFalse("a single item's source", QueueVerbs.scopeChoice("plex:42", 5));
        assertFalse(QueueVerbs.scopeChoice("", 5));
    }

    @Test public void eachChoiceBuildsItsCommand() throws Exception {
        JSONObject whole = QueueVerbs.handOffLoad("tv", "c:plex:100", "plex:42", false, false);
        assertEquals("plex:100", whole.optString("queue"));
        assertEquals("plex:42", whole.optString("startItem"));
        assertFalse(whole.has("play"));
        JSONObject one = QueueVerbs.handOffLoad("tv", "c:plex:100", "plex:42", false, true);
        assertEquals("plex:42", one.optString("play"));
        assertFalse(one.has("queue"));
        assertFalse(one.has("startItem"));
        JSONObject single = QueueVerbs.handOffLoad("tv", "plex:42", "plex:42", false, false);
        assertEquals("plex:42", single.optString("play"));
        assertEquals("default", QueueVerbs.scopeWord(false));
        assertEquals("override", QueueVerbs.scopeWord(true));
    }
}
