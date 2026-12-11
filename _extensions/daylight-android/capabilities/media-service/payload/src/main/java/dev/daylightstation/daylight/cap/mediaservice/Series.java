package dev.daylightstation.daylight.cap.mediaservice;

import org.json.JSONException;
import org.json.JSONObject;

/**
 * An episode's place in its series (spec S6), as the shell's series line takes it:
 * {title?, season?: {number, title?, of?}, episode: {number, of?}}. Home's neutral
 * {@code series} block is read first (at the top of a /play or /queue answer, or in its
 * metadata); a home without it still names the episode's number in the fields every answer
 * already carries (itemIndex, parentIndex, the show and season titles), so the line shows
 * the number before home is updated, with no counts. Null when the item is not an episode
 * or has no number. Pure.
 */
final class Series {
    private Series() { }

    static JSONObject of(JSONObject item) {
        if (item == null) return null;
        JSONObject meta = item.optJSONObject("metadata");
        JSONObject block = item.optJSONObject("series");
        if (block == null && meta != null) block = meta.optJSONObject("series");
        try {
            if (block != null) return normal(block);
            return fromFields(item, meta);
        } catch (JSONException unreadable) {
            return null;
        }
    }

    private static JSONObject normal(JSONObject block) throws JSONException {
        JSONObject ep = block.optJSONObject("episode");
        int number = ep == null ? 0 : ep.optInt("number", 0);
        if (number < 1) return null;
        JSONObject out = new JSONObject();
        String title = Json.str(block, "title").trim();
        if (!title.isEmpty()) out.put("title", title);
        JSONObject s = block.optJSONObject("season");
        if (s != null && s.has("number") && s.optInt("number", -1) >= 0) {
            int season = s.optInt("number");
            JSONObject so = new JSONObject().put("number", season);
            String st = Json.str(s, "title").trim();
            if (!st.isEmpty()) so.put("title", st);
            int seasons = s.optInt("of", 0);
            if (seasons >= Math.max(1, season)) so.put("of", seasons);
            out.put("season", so);
        }
        JSONObject eo = new JSONObject().put("number", number);
        int episodes = ep.optInt("of", 0);
        if (episodes >= number) eo.put("of", episodes);
        return out.put("episode", eo);
    }

    /** The fields an answer carries today: only an episode's (a track has a parentIndex and an index too). */
    private static JSONObject fromFields(JSONObject item, JSONObject meta) throws JSONException {
        String type = Json.first(Json.str(item, "type"), meta == null ? "" : Json.str(meta, "type"));
        boolean episode = "episode".equals(type) || "show".equals(Json.first(Json.str(item, "grandparentType"),
                meta == null ? "" : Json.str(meta, "grandparentType"))) || !Json.str(item, "showId").isEmpty();
        if (!episode) return null;
        int number = Math.max(item.optInt("itemIndex", 0), meta == null ? 0 : meta.optInt("itemIndex", 0));
        if (number < 1) return null;
        JSONObject block = new JSONObject();
        String title = Json.first(Json.str(item, "showTitle"), Json.str(item, "grandparentTitle"),
                meta == null ? "" : Json.str(meta, "grandparentTitle"));
        if (!title.isEmpty()) block.put("title", title);
        int season = item.has("parentIndex") ? item.optInt("parentIndex", -1) : meta == null ? -1 : meta.optInt("parentIndex", -1);
        if (season >= 0) {
            JSONObject so = new JSONObject().put("number", season);
            String st = Json.first(Json.str(item, "seasonTitle"), Json.str(item, "parentTitle"),
                    meta == null ? "" : Json.str(meta, "parentTitle"));
            if (!st.isEmpty()) so.put("title", st);
            block.put("season", so);
        }
        block.put("episode", new JSONObject().put("number", number));
        return normal(block);
    }
}
