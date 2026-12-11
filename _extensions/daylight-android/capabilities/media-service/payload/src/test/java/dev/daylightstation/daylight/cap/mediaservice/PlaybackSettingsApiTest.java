package dev.daylightstation.daylight.cap.mediaservice;

import static org.junit.Assert.*;

import org.json.JSONObject;
import org.junit.Test;

/** The playback settings layer's routes as the phone reads and writes them (playback-quality.md, "Playback context"). */
public class PlaybackSettingsApiTest {
    /** An answer in the route's shape: a course episode, no person memory, a capped quality. */
    static final String ANSWER = "{\"context\":{\"personId\":\"viewer-a\",\"collectionKey\":\"plex:500\",\"contentClass\":\"spoken\","
            + "\"intent\":\"default\",\"libraryId\":\"plex/17_lectures\",\"resolved\":true,\"intentKnown\":true},"
            + "\"settings\":{\"playbackRate\":{\"value\":1.5,\"source\":\"personClass\"},"
            + "\"quality\":{\"value\":\"480\",\"source\":\"class\",\"requested\":\"auto\",\"capped\":true},"
            + "\"autoAdjust\":{\"value\":\"down\",\"source\":\"class\"}}}";

    @Test public void anAnswerIsReadIntoItsRateQualityAndContext() throws Exception {
        PlaybackSettingsApi.Resolved r = PlaybackSettingsApi.parse(new JSONObject(ANSWER));
        assertEquals(1.5f, r.rate, 0);
        assertEquals("personClass", r.rateSource);
        assertEquals("480", r.quality);
        assertEquals("class", r.qualitySource);
        assertTrue(r.capped);
        assertEquals("plex:500", r.collectionKey);
        assertEquals("spoken", r.contentClass);
        assertEquals("default", r.intent);
        assertTrue(r.resolved);
        assertFalse(PlaybackSettingsApi.parse(new JSONObject(ANSWER.replace("\"resolved\":true", "\"resolved\":false"))).resolved);
    }

    @Test public void anAnswerWithNoRateIsRefused() throws Exception {
        try {
            PlaybackSettingsApi.parse(new JSONObject("{\"context\":{},\"settings\":{\"playbackRate\":{\"source\":\"class\"}}}"));
            fail();
        } catch (IllegalArgumentException expected) { /* never a made-up rate */ }
        try {
            PlaybackSettingsApi.parse(new JSONObject("{\"settings\":{\"playbackRate\":{\"value\":0,\"source\":\"class\"}}}"));
            fail();
        } catch (IllegalArgumentException expected) { /* nor a rate out of range */ }
    }

    @Test public void theFlatReplyCarriesEveryField() throws Exception {
        JSONObject flat = PlaybackSettingsApi.parse(new JSONObject(ANSWER)).toJson();
        assertEquals(1.5, flat.getDouble("rate"), 0);
        assertEquals("personClass", flat.getString("rateSource"));
        assertEquals("plex:500", flat.getString("collectionKey"));
        assertEquals("spoken", flat.getString("contentClass"));
        assertTrue(flat.getBoolean("capped"));
        assertTrue(flat.getBoolean("resolved"));
    }

    @Test public void aChoiceBodyWithOnlyARateHasNoQualityKey() throws Exception {
        JSONObject body = PlaybackSettingsApi.choiceBody("plex:501", null, null, "collection", 1.5f, null);
        assertEquals("plex:501", body.getString("contentId"));
        assertEquals("collection", body.getString("scope"));
        assertEquals(1.5, body.getJSONObject("choice").getDouble("playbackRate"), 0);
        assertFalse(body.getJSONObject("choice").has("quality"));
        assertFalse(body.has("intent"));
        assertFalse(body.has("listId"));
    }

    @Test public void aChoiceBodyKeepsTheFieldsGiven() throws Exception {
        JSONObject body = PlaybackSettingsApi.choiceBody("plex:501", "drive", "talks", "class", null, "240");
        assertEquals("drive", body.getString("intent"));
        assertEquals("talks", body.getString("listId"));
        assertEquals("240", body.getJSONObject("choice").getString("quality"));
        assertFalse(body.getJSONObject("choice").has("playbackRate"));
    }

    @Test public void aChoiceWithNothingChosenIsRefused() {
        try { PlaybackSettingsApi.choiceBody("plex:501", null, null, "collection", null, null); fail(); }
        catch (IllegalArgumentException expected) { }
        try { PlaybackSettingsApi.choiceBody("not an id", null, null, "collection", 1f, null); fail(); }
        catch (IllegalArgumentException expected) { }
        try { PlaybackSettingsApi.choiceBody("plex:501", null, null, "everything", 1f, null); fail(); }
        catch (IllegalArgumentException expected) { }
    }

    @Test public void theQueryEncodesEachValueAndNamesTheNetwork() {
        assertEquals("/api/v1/playback-settings?contentId=plex%3A501&network=metered&listId=a%20b",
                PlaybackSettingsApi.query("plex:501", null, PlaybackSettingsApi.network(true), "a b"));
        assertEquals("/api/v1/playback-settings?contentId=plex%3A501&intent=drive&network=unmetered",
                PlaybackSettingsApi.query("plex:501", "drive", PlaybackSettingsApi.network(false), ""));
    }
}
