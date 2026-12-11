package dev.daylightstation.daylight.cap.mediaservice;

import org.json.JSONObject;

/**
 * The playback settings layer's two routes (playback-quality.md, "Playback context"): which rate
 * and quality apply to an item for this phone's person, and an explicit choice to remember. The
 * query and the body are built here from checked values; the answer is read into a flat reply
 * for the installed service. Pure: the HTTP goes through BackendMediaApi.
 */
final class PlaybackSettingsApi {
    private PlaybackSettingsApi() { }

    static final String ROUTE = "/api/v1/playback-settings";
    static final String CHOICE_ROUTE = ROUTE + "/choice";
    static final float MIN_RATE = 0.5f, MAX_RATE = 3f;

    /** The layer's answer for one item, as the phone uses it. */
    static final class Resolved {
        final float rate;
        final String rateSource, quality, qualitySource, collectionKey, contentClass, intent;
        final boolean capped;
        /** Home found the item: else its settings are the household's generic ones, keyed by the bare id. */
        final boolean resolved;

        Resolved(float rate, String rateSource, String quality, String qualitySource, boolean capped,
                 String collectionKey, String contentClass, String intent, boolean resolved) {
            this.rate = rate;
            this.rateSource = rateSource;
            this.quality = quality;
            this.qualitySource = qualitySource;
            this.capped = capped;
            this.collectionKey = collectionKey;
            this.contentClass = contentClass;
            this.intent = intent;
            this.resolved = resolved;
        }

        /** The reply the installed service reads (its SettingsAnswer). */
        JSONObject toJson() throws org.json.JSONException {
            return new JSONObject().put("rate", decimal(rate)).put("rateSource", rateSource)
                    .put("quality", quality).put("qualitySource", qualitySource).put("capped", capped)
                    .put("collectionKey", collectionKey).put("contentClass", contentClass).put("intent", intent)
                    .put("resolved", resolved);
        }
    }

    /** "metered" or "unmetered": the network the layer caps quality for (the same link the metered play asks for 720 on). */
    static String network(boolean metered) { return metered ? "metered" : "unmetered"; }

    /** The GET path for an item. Null or empty values are left out. */
    static String query(String contentId, String intent, String network, String listId) {
        if (!ContentId.valid(contentId)) throw new IllegalArgumentException("contentId");
        StringBuilder q = new StringBuilder(ROUTE).append("?contentId=").append(ContentPath.encode(contentId));
        if (present(intent)) q.append("&intent=").append(ContentPath.encode(intent));
        if (present(network)) q.append("&network=").append(ContentPath.encode(network));
        if (present(listId)) q.append("&listId=").append(ContentPath.encode(listId));
        return q.toString();
    }

    /**
     * Reads the GET answer. An answer with no usable rate is refused (IllegalArgumentException):
     * the phone keeps what it has rather than play at a rate nobody chose.
     */
    static Resolved parse(JSONObject answer) {
        JSONObject context = answer.optJSONObject("context");
        JSONObject settings = answer.optJSONObject("settings");
        JSONObject rate = settings == null ? null : settings.optJSONObject("playbackRate");
        if (rate == null || !rate.has("value")) throw new IllegalArgumentException("no playback rate");
        double value = rate.optDouble("value", Double.NaN);
        if (Double.isNaN(value) || value < MIN_RATE || value > MAX_RATE) throw new IllegalArgumentException("playback rate out of range");
        JSONObject quality = settings.optJSONObject("quality");
        return new Resolved((float) value, rate.optString("source", ""),
                quality == null ? "" : quality.optString("value", ""), quality == null ? "" : quality.optString("source", ""),
                quality != null && quality.optBoolean("capped", false),
                context == null ? "" : context.optString("collectionKey", ""),
                context == null ? "" : context.optString("contentClass", ""),
                context == null ? "" : context.optString("intent", ""),
                context == null || context.optBoolean("resolved", true));
    }

    /**
     * The POST body of an explicit choice. Null fields are left out; at least one of {@code rate}
     * and {@code quality} is required. {@code scope} is "collection" or "class".
     */
    static JSONObject choiceBody(String contentId, String intent, String listId, String scope, Float rate, String quality) {
        if (!ContentId.valid(contentId)) throw new IllegalArgumentException("contentId");
        if (!"collection".equals(scope) && !"class".equals(scope)) throw new IllegalArgumentException("scope");
        if (rate == null && !present(quality)) throw new IllegalArgumentException("nothing chosen");
        if (rate != null && (rate.isNaN() || rate < MIN_RATE || rate > MAX_RATE)) throw new IllegalArgumentException("playback rate out of range");
        try {
            JSONObject choice = new JSONObject();
            if (rate != null) choice.put("playbackRate", decimal(rate));
            if (present(quality)) choice.put("quality", quality);
            JSONObject body = new JSONObject().put("contentId", contentId).put("scope", scope).put("choice", choice);
            if (present(intent)) body.put("intent", intent);
            if (present(listId)) body.put("listId", listId);
            return body;
        } catch (org.json.JSONException never) {
            throw new IllegalStateException(never);
        }
    }

    /** A float rate as the decimal it was chosen as (1.1, never 1.100000023841858). */
    static double decimal(float rate) { return Math.round(rate * 100.0) / 100.0; }

    private static boolean present(String s) { return s != null && !s.isEmpty(); }
}
