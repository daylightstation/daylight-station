package dev.daylightstation.daylight.cap.mediaservice.shell;

import static org.junit.Assert.*;

import java.io.File;
import java.nio.file.Files;

import org.junit.Rule;
import org.junit.Test;
import org.junit.rules.TemporaryFolder;

/** Home's last rate per collection, kept across restarts (playback context plan, Task 15). */
public class SpeedCacheTest {
    @Rule public TemporaryFolder tmp = new TemporaryFolder();

    @Test public void aRateSurvivesARestartAndARemovalToo() throws Exception {
        File f = new File(tmp.getRoot(), SpeedCache.FILE);
        SpeedCache c = new SpeedCache(f);
        c.put("album:a course", 1.5f);
        c.put("list:talks", 1.1f);
        c.remove("list:talks");
        SpeedCache again = new SpeedCache(f);
        assertEquals(1.5f, again.get("album:a course"), 0);
        assertNull(again.get("list:talks"));
    }

    @Test public void onlyTheNewestCollectionsAreKept() {
        SpeedCache c = new SpeedCache(new File(tmp.getRoot(), SpeedCache.FILE));
        for (int i = 0; i <= SpeedCache.MAX; i++) c.put("album:" + i, 1.5f);
        assertNull(c.get("album:0"));
        assertNotNull(c.get("album:" + SpeedCache.MAX));
    }

    @Test public void aDamagedFileIsAnEmptyCache() throws Exception {
        File f = new File(tmp.getRoot(), SpeedCache.FILE);
        Files.write(f.toPath(), "{not json".getBytes("UTF-8"));
        assertNull(new SpeedCache(f).get("album:a course"));
    }
}
