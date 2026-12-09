package dev.daylightstation.daylight.cap.nativehome;

import static org.junit.Assert.*;

import dev.daylightstation.daylight.core.CoreRuntime;
import dev.daylightstation.daylight.core.backend.Backend;
import dev.daylightstation.daylight.core.backend.Http;
import dev.daylightstation.daylight.core.testing.TestCore;

import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Before;
import org.junit.Rule;
import org.junit.Test;
import org.junit.rules.TemporaryFolder;

import java.io.File;
import java.io.IOException;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

public class PhotoCacheTest {
    @Rule public TemporaryFolder tmp = new TemporaryFolder();

    static final class FakeHttp implements Http {
        final Map<String, Reply> answers = new java.util.HashMap<>();
        final List<String> asked = new ArrayList<>();
        boolean down;
        @Override public Reply get(String url) throws IOException {
            asked.add(url);
            if (down) throw new IOException("no route");
            Reply r = answers.get(url);
            return r == null ? new Reply(404, "{}") : r;
        }
        @Override public Reply postJson(String url, String json) { throw new UnsupportedOperationException(); }
        @Override public Reply postFile(String url, String type, File f, Map<String, String> h) { throw new UnsupportedOperationException(); }
    }

    static final class FakeFetch implements PhotoCache.Fetch {
        final List<String> fetched = new ArrayList<>();
        @Override public int to(String url, File dest, long limit) throws IOException {
            fetched.add(url);
            if (url.contains("missing")) return 404;
            Files.write(dest.toPath(), ("image of " + url).getBytes());
            return 200;
        }
    }

    static String answer(String... thumbnails) throws Exception {
        JSONArray items = new JSONArray();
        for (String t : thumbnails) items.put(new JSONObject().put("thumbnail", t));
        return new JSONObject().put("items", items).toString();
    }

    private Backend backend;
    private FakeHttp http;
    private FakeFetch fetch;
    private PhotoCache cache;
    private static final String Q = "https://home.example/api/v1/queue/query:a-photos?limit=40";

    @Before public void setUp() throws Exception {
        CoreRuntime core = TestCore.create(tmp.newFolder());
        backend = Backend.from(core.settings(), "tablet", false);
        core.settings().set(Backend.BASE_URL, "https://home.example");
        http = new FakeHttp();
        fetch = new FakeFetch();
        cache = new PhotoCache(tmp.newFolder("panels"), http, fetch, f -> f.length() > 0);
    }

    @Test public void aBatchIsTheQuerysThumbnailsMadeAbsoluteAgainstTheBackend() throws Exception {
        http.answers.put(Q, new Http.Reply(200, answer("/api/v1/proxy/immich/assets/1/thumbnail",
                "https://elsewhere.example/x.jpg", "/api/v1/proxy/immich/assets/missing/thumbnail",
                "/api/v1/proxy/immich/assets/2/thumbnail")));
        assertTrue(cache.due("a-photos", 1000));
        assertEquals(2, cache.refresh(backend, "a-photos", 1000));
        assertEquals("another origin is never fetched", 3, fetch.fetched.size());
        assertTrue(fetch.fetched.get(0).startsWith("https://home.example/api/v1/proxy/immich/"));
        assertEquals(2, cache.photos("a-photos").size());
        assertEquals(1000, cache.fetchedAt("a-photos"));
        assertFalse(cache.due("a-photos", 1000 + PhotoCache.REFRESH_MS - 1));
        assertTrue(cache.due("a-photos", 1000 + PhotoCache.REFRESH_MS));
    }

    @Test public void aFailedRefreshKeepsTheLastBatchForOfflineUse() throws Exception {
        http.answers.put(Q, new Http.Reply(200, answer("/api/v1/proxy/immich/assets/1/thumbnail")));
        cache.refresh(backend, "a-photos", 1000);
        http.down = true;
        try { cache.refresh(backend, "a-photos", 2000); fail(); } catch (IOException expected) { }
        http.down = false;
        http.answers.put(Q, new Http.Reply(200, answer()));
        try { cache.refresh(backend, "a-photos", 3000); fail(); } catch (IOException expected) { assertEquals("the query has no photos", expected.getMessage()); }
        assertEquals(1, cache.photos("a-photos").size());
        assertEquals(1000, cache.fetchedAt("a-photos"));
    }

    @Test public void aBatchIsCappedAndQueriesNoLongerListedAreDropped() throws Exception {
        String[] many = new String[60];
        for (int i = 0; i < many.length; i++) many[i] = "/api/v1/proxy/immich/assets/" + i + "/thumbnail";
        http.answers.put(Q, new Http.Reply(200, answer(many)));
        assertEquals(PhotoCache.MAX_PHOTOS, cache.refresh(backend, "a-photos", 1000));
        cache.keepOnly(java.util.Collections.singletonList("b-photos"));
        assertTrue(cache.photos("a-photos").isEmpty());
    }

    @Test public void aFailedRefreshIsTriedAgainSoonThenLessOften() {
        assertEquals(60_000, PhotoCache.retryAfterMs(1));
        assertEquals(120_000, PhotoCache.retryAfterMs(2));
        assertEquals(480_000, PhotoCache.retryAfterMs(4));
        assertEquals(600_000, PhotoCache.retryAfterMs(5));
        assertEquals(600_000, PhotoCache.retryAfterMs(50));
    }
}
