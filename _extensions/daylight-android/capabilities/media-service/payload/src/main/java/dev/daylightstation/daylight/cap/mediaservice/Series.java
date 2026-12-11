package dev.daylightstation.daylight.cap.mediaservice;

import org.json.JSONException;
import org.json.JSONObject;

/**
 * An episode's place in its series (spec S6), as the shell's series line takes it:
 * {title?, season?: {number, title?, of?}, episode: {number, of?}}. Read only from home's
 * neutral {@code series} block (at the top of a /play or /queue answer, or in its metadata):
 * home deploys before the phone, so there is no reading of raw provider fields. Null when the
 * answer has no block or the block has no episode number. Pure.
 */
final class Series {
    private Series() { }

    static JSONObject of(JSONObject item) {
        if (item == null) return null;
        JSONObject meta = item.optJSONObject("metadata");
        JSONObject block = item.optJSONObject("series");
        if (block == null && meta != null) block = meta.optJSONObject("series");
        try {
            return block == null ? null : normal(block);
        } catch (JSONException unreadable) {
            return null;
        }
    }

    /**
     * An episode's show and season as home presents them beside it ({@code showId}, {@code seasonId},
     * {@code showTitle}, {@code seasonTitle}: a /queue item or a /play answer), for Now playing's chips;
     * null when it names neither id.
     */
    static JSONObject context(JSONObject item) {
        if (item == null) return null;
        String show = Json.str(item, "showId"), season = Json.str(item, "seasonId");
        if (show.isEmpty() && season.isEmpty()) return null;
        try {
            JSONObject out = new JSONObject();
            if (!show.isEmpty()) out.put("showId", show);
            if (!season.isEmpty()) out.put("seasonId", season);
            String st = Json.str(item, "showTitle"), et = Json.str(item, "seasonTitle");
            if (!st.isEmpty()) out.put("showTitle", st);
            if (!et.isEmpty()) out.put("seasonTitle", et);
            return out;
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
}
