package dev.daylightstation.daylight.cap.nativehome;

import dev.daylightstation.daylight.core.backend.Backend;
import dev.daylightstation.daylight.core.backend.Http;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

/**
 * The household's roster for the parent menu's "Who's there?", kept on the tablet so the menu
 * works with Wi-Fi down: household.yml users in household order (GET /api/v1/household/roster,
 * the order every picker shows) and each face from /api/v1/static/img/users/<id>?w=192, cut
 * to a square.
 * state/parent-roster/roster.json holds {atMs, users:[{id, name, label}]}, beside <id>.img.
 * A failed refresh keeps what is there.
 */
final class Roster {
    static final long REFRESH_MS = 24L * 60 * 60 * 1000;
    static final int AVATAR_PX = 192;
    static final int MAX_PEOPLE = 24;

    static final class Person {
        final String id, name, label;
        final File avatar;

        Person(String id, String name, String label, File avatar) {
            this.id = id;
            this.name = name;
            this.label = label;
            this.avatar = avatar;
        }

        /** As the piano's picker shows a person in a family roster: the relational label, else the name. */
        String shown() { return label.isEmpty() ? (name.isEmpty() ? id : name) : label; }
    }

    /** A string field, or "" for one that is missing or JSON null (optString would give "null"). */
    static String text(JSONObject o, String key) {
        Object v = o.opt(key);
        return v instanceof String ? ((String) v).trim() : "";
    }

    /** The piano picker's balance (profilePickerLayout.columnsForCount): up to 4 a row, rows even. */
    static int columnsFor(int count) {
        if (count <= 1) return 1;
        int rows = (count + 3) / 4;
        return (count + rows - 1) / rows;
    }

    private final File dir;
    private final Http http;
    private final PhotoCache.Fetch fetch;
    private final PhotoCache.Shrink shrink;

    Roster(File dir, Http http, PhotoCache.Fetch fetch, PhotoCache.Shrink shrink) {
        this.dir = dir;
        this.http = http;
        this.fetch = fetch;
        this.shrink = shrink;
    }

    private JSONObject stored() {
        try {
            File f = new File(dir, "roster.json");
            return f.isFile() ? new JSONObject(new String(Files.readAllBytes(f.toPath()), StandardCharsets.UTF_8)) : new JSONObject();
        } catch (Exception e) {
            return new JSONObject();
        }
    }

    /** The cached roster, in household order; empty before the first fetch. */
    List<Person> people() {
        JSONArray a = stored().optJSONArray("users");
        if (a == null) return Collections.emptyList();
        List<Person> out = new ArrayList<>();
        for (int i = 0; i < a.length(); i++) {
            JSONObject u = a.optJSONObject(i);
            if (u == null) continue;
            String id = u.optString("id");
            File img = new File(dir, id + ".img");
            out.add(new Person(id, u.optString("name"), u.optString("label"), img.isFile() ? img : null));
        }
        return out;
    }

    boolean due(long nowMs) { return people().isEmpty() || nowMs - stored().optLong("atMs", 0) >= REFRESH_MS; }

    /** Fetch the roster and the faces. Returns how many people; throws and keeps the last on failure. */
    int refresh(Backend backend, long nowMs) throws IOException {
        Http.Reply r = http.get(backend.url("/api/v1/household/roster"), PhotoCache.NO_CACHE);
        if (!r.ok()) throw new IOException("the roster answered HTTP " + r.status);
        JSONArray users;
        try { users = new JSONObject(r.body).optJSONArray("users"); }
        catch (Exception e) { throw new IOException("the roster's answer is not JSON"); }
        if (users == null || users.length() == 0) throw new IOException("the roster is empty");
        if (!dir.isDirectory() && !dir.mkdirs()) throw new IOException("no folder for the roster");
        JSONArray kept = new JSONArray();
        File download = new File(dir, "download.tmp");
        try {
            for (int i = 0; i < users.length() && kept.length() < MAX_PEOPLE; i++) {
                JSONObject u = users.optJSONObject(i);
                String id = u == null ? "" : u.optString("id");
                if (!id.matches("[A-Za-z0-9_-]{1,64}")) continue;
                kept.put(new JSONObject().put("id", id).put("name", text(u, "name"))
                        .put("label", text(u, "group_label").isEmpty() ? text(u, "groupLabel") : text(u, "group_label")));
                File img = new File(dir, id + ".img");
                try {
                    int status = fetch.to(backend.url("/api/v1/static/img/users/" + id + "?w=" + AVATAR_PX), download, 2_000_000L);
                    if (status == 200) shrink.to(download, img, AVATAR_PX);
                } catch (IOException faceMissing) {
                    // The last face stays; the person is still listed.
                } finally {
                    Files.deleteIfExists(download.toPath());
                }
            }
            Files.write(new File(dir, "roster.json").toPath(),
                    new JSONObject().put("atMs", nowMs).put("users", kept).toString().getBytes(StandardCharsets.UTF_8));
        } catch (org.json.JSONException e) {
            throw new IOException("the roster could not be kept");
        }
        return kept.length();
    }
}
