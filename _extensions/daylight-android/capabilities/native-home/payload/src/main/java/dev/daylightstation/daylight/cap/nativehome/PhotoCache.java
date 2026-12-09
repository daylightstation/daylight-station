package dev.daylightstation.daylight.cap.nativehome;

import dev.daylightstation.daylight.core.backend.Backend;
import dev.daylightstation.daylight.core.backend.Http;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

/**
 * The photo panels' light cache: for each saved query, up to MAX_PHOTOS thumbnails on disk
 * (files/.../home-panels/<query>/), taken from GET /api/v1/queue/query:<query>?limit=40.
 * The slideshow runs from here, so it goes on with the backend out of reach. A refresh
 * fills a new folder and swaps it in only when at least one photo came, so a failed
 * refresh leaves the last batch. A thumbnail is a backend path (the Immich proxy) made
 * absolute against the backend's origin; one that points anywhere else is skipped.
 */
final class PhotoCache {
    static final int MAX_PHOTOS = 40;
    static final long MAX_BYTES = 1_500_000L;
    static final long REFRESH_MS = 4L * 60 * 60 * 1000;
    /** After a failed refresh: 1 minute, doubling to at most 10. */
    static final long RETRY_MIN_MS = 60_000L;
    static final long RETRY_MAX_MS = 10L * 60 * 1000;

    /** How long to wait after this many failures in a row (1 or more). */
    static long retryAfterMs(int failures) {
        long ms = RETRY_MIN_MS;
        for (int i = 1; i < failures && ms < RETRY_MAX_MS; i++) ms *= 2;
        return Math.min(ms, RETRY_MAX_MS);
    }

    /** Downloads one file. Returns the HTTP status; the file is written only on 200. */
    interface Fetch { int to(String url, File dest, long limit) throws IOException; }

    /** Whether a downloaded file is an image that decodes (BitmapFactory bounds on Android). */
    interface Check { boolean isImage(File f); }

    static final java.util.Map<String, String> NO_CACHE = java.util.Collections.unmodifiableMap(new java.util.HashMap<String, String>() {{
        put("Cache-Control", "no-cache");
        put("Pragma", "no-cache");
    }});

    private final File root;
    private final Http http;
    private final Fetch fetch;
    private final Check check;

    PhotoCache(File root, Http http, Fetch fetch, Check check) {
        this.root = root;
        this.http = http;
        this.fetch = fetch;
        this.check = check;
    }

    private File dir(String query) { return new File(root, query); }

    /** The cached photos of a query, as paths; empty when there are none. */
    List<String> photos(String query) {
        File[] files = dir(query).listFiles((d, name) -> name.endsWith(".img"));
        if (files == null) return Collections.emptyList();
        List<String> out = new ArrayList<>();
        for (File f : files) out.add(f.getPath());
        Collections.sort(out);
        return out;
    }

    /** When the query's batch was last fetched (ms), or 0. */
    long fetchedAt(String query) {
        try {
            File f = new File(dir(query), "fetched.json");
            if (!f.isFile()) return 0;
            return new JSONObject(new String(Files.readAllBytes(f.toPath()), StandardCharsets.UTF_8)).optLong("atMs", 0);
        } catch (Exception e) {
            return 0;
        }
    }

    /** Whether a refresh is due: no batch, or the batch is older than REFRESH_MS. */
    boolean due(String query, long nowMs) {
        return photos(query).isEmpty() || nowMs - fetchedAt(query) >= REFRESH_MS;
    }

    /**
     * Fetch a new batch. Returns how many photos it holds; throws (and keeps the last
     * batch) when none came.
     */
    int refresh(Backend backend, String query, long nowMs) throws IOException { return refresh(backend, query, nowMs, 0); }

    /**
     * As above. Every request asks proxies for a fresh answer (Cache-Control: no-cache), and
     * a retry ({@code attempt} > 0) also carries its own query parameter, so a proxy that
     * keeps an error answer (a 502 from a restart) cannot hand the same answer back.
     */
    int refresh(Backend backend, String query, long nowMs, int attempt) throws IOException {
        String path = "/api/v1/queue/query:" + query + "?limit=" + MAX_PHOTOS + (attempt > 0 ? "&retry=" + attempt : "");
        Http.Reply r = http.get(backend.url(path), NO_CACHE);
        if (!r.ok()) throw new IOException("the query answered HTTP " + r.status);
        JSONArray items;
        try { items = new JSONObject(r.body).optJSONArray("items"); }
        catch (Exception e) { throw new IOException("the query's answer is not JSON"); }
        if (items == null) items = new JSONArray();
        File fresh = new File(root, query + ".new");
        deleteTree(fresh);
        if (!fresh.mkdirs()) throw new IOException("no folder for the batch");
        int kept = 0;
        IOException lastFailure = null;
        for (int i = 0; i < items.length() && kept < MAX_PHOTOS; i++) {
            JSONObject item = items.optJSONObject(i);
            String url = item == null ? null : backend.absolute(item.optString("thumbnail", ""));
            if (url == null) continue;
            File dest = new File(fresh, String.format(java.util.Locale.ROOT, "%02d.img", kept));
            try {
                int status = fetch.to(url, dest, MAX_BYTES);
                if (status == 200 && check.isImage(dest)) kept++;
                else Files.deleteIfExists(dest.toPath());
            } catch (IOException e) {
                lastFailure = e;
                Files.deleteIfExists(dest.toPath());
            }
        }
        if (kept == 0) {
            deleteTree(fresh);
            if (lastFailure != null) throw lastFailure;
            throw new IOException(items.length() == 0 ? "the query has no photos" : "no photo could be fetched");
        }
        Files.write(new File(fresh, "fetched.json").toPath(),
                atJson(nowMs).toString().getBytes(StandardCharsets.UTF_8));
        File old = new File(root, query + ".old");
        deleteTree(old);
        File current = dir(query);
        if (current.exists() && !current.renameTo(old)) deleteTree(current);
        if (!fresh.renameTo(current)) throw new IOException("the batch could not be put in place");
        deleteTree(old);
        return kept;
    }

    /** Remove the batches of queries no longer listed. */
    void keepOnly(List<String> queries) {
        File[] dirs = root.listFiles(File::isDirectory);
        if (dirs == null) return;
        for (File d : dirs) {
            String name = d.getName().replaceAll("\\.(new|old)$", "");
            if (!queries.contains(name)) deleteTree(d);
        }
    }

    static void deleteTree(File f) {
        File[] kids = f.listFiles();
        if (kids != null) for (File k : kids) deleteTree(k);
        //noinspection ResultOfMethodCallIgnored
        f.delete();
    }

    /** Over HttpURLConnection with the device header, as the backend client sends it. No redirects. */
    static final class Over implements Fetch {
        private final dev.daylightstation.daylight.core.backend.BackendHttp.DeviceHeader device;

        Over(dev.daylightstation.daylight.core.backend.BackendHttp.DeviceHeader device) { this.device = device; }

        @Override public int to(String url, File dest, long limit) throws IOException {
            HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
            c.setInstanceFollowRedirects(false);
            c.setConnectTimeout(10_000);
            c.setReadTimeout(20_000);
            c.setRequestProperty("X-Daylight-Device", device.value());
            for (java.util.Map.Entry<String, String> h : NO_CACHE.entrySet()) c.setRequestProperty(h.getKey(), h.getValue());
            try {
                int status = c.getResponseCode();
                if (status != 200) return status;
                long written = 0;
                try (InputStream in = c.getInputStream(); OutputStream out = new FileOutputStream(dest)) {
                    byte[] buf = new byte[16384];
                    int n;
                    while ((n = in.read(buf)) > 0) {
                        written += n;
                        if (written > limit) throw new IOException("a thumbnail larger than " + limit + " bytes");
                        out.write(buf, 0, n);
                    }
                }
                return 200;
            } finally {
                c.disconnect();
            }
        }
    }

    private static JSONObject atJson(long ms) {
        try { return new JSONObject().put("atMs", ms); } catch (Exception e) { throw new IllegalStateException(e); }
    }
}
