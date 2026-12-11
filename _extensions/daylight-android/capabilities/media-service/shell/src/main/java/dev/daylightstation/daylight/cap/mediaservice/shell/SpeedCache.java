package dev.daylightstation.daylight.cap.mediaservice.shell;

import android.content.Context;

import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * The last rate home's playback settings layer gave per local collection key ({@link ContextSpeed.Cache}),
 * so a collection's speed applies at once, and with no network. A small JSON file in the app's files
 * dir, written only from home's answers; the newest {@link #MAX} collections are kept. One per
 * process: the session, Browse and Now playing read the same one.
 */
final class SpeedCache implements ContextSpeed.Cache {
    static final String FILE = "playback-speeds.json";
    static final int MAX = 200;

    private static SpeedCache shared;

    static synchronized SpeedCache get(Context c) {
        if (shared == null) shared = new SpeedCache(new File(c.getApplicationContext().getFilesDir(), FILE));
        return shared;
    }

    private final File file;
    /** Oldest first; a put moves its key to the end. */
    private final LinkedHashMap<String, Float> rates = new LinkedHashMap<>();

    SpeedCache(File file) {
        this.file = file;
        try {
            if (file.exists()) {
                JSONObject o = new JSONObject(new String(Files.readAllBytes(file.toPath()), StandardCharsets.UTF_8));
                for (Iterator<String> k = o.keys(); k.hasNext(); ) {
                    String key = k.next();
                    double v = o.optDouble(key, Double.NaN);
                    if (!Double.isNaN(v) && v >= LongForm.MIN_SPEED && v <= LongForm.MAX_SPEED) rates.put(key, (float) v);
                }
            }
        } catch (Exception unreadable) {
            rates.clear(); // a damaged file is an empty cache: home answers again
        }
    }

    @Override public synchronized Float get(String key) { return rates.get(key); }

    @Override public synchronized void put(String key, float rate) {
        if (key == null || key.isEmpty()) return;
        float r = LongForm.clampSpeed(rate);
        Float was = rates.remove(key);
        rates.put(key, r);
        while (rates.size() > MAX) rates.remove(rates.keySet().iterator().next());
        // The same answer again only refreshes its place in memory: no write per item played.
        if (was == null || Math.abs(was - r) >= 0.001f) write();
    }

    @Override public synchronized void remove(String key) {
        if (rates.remove(key) != null) write();
    }

    private void write() {
        try {
            JSONObject o = new JSONObject();
            for (Map.Entry<String, Float> e : rates.entrySet()) o.put(e.getKey(), Math.round(e.getValue() * 100.0) / 100.0);
            File tmp = new File(file.getPath() + ".tmp");
            try (FileOutputStream out = new FileOutputStream(tmp)) {
                out.write(o.toString().getBytes(StandardCharsets.UTF_8));
                out.getFD().sync();
            }
            if (!tmp.renameTo(file)) tmp.delete();
        } catch (Exception cannotWrite) {
            // Memory still has it; the next answer writes again.
        }
    }
}
