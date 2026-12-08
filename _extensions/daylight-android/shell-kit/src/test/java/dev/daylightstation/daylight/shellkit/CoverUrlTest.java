package dev.daylightstation.daylight.shellkit;

import static org.junit.Assert.assertEquals;

import org.junit.Test;

public class CoverUrlTest {
    private static final String THUMB = "https://example.test/api/v1/proxy/plex/library/metadata/56088/thumb/1792142347";

    @Test public void aPlexImageIsAskedForAtOneSize() {
        assertEquals(THUMB + "?w=1200&h=1200", CoverUrl.sized(THUMB));
        assertEquals(THUMB + "?X-Plex=1&w=1200&h=1200", CoverUrl.sized(THUMB + "?X-Plex=1"));
    }

    @Test public void othersAndAlreadySizedOnesAreLeftAlone() {
        assertEquals(THUMB + "?w=300&h=300", CoverUrl.sized(THUMB + "?w=300&h=300"));
        String resize = "https://example.test/api/v1/proxy/plex/photo/:/transcode?width=40&url=x";
        assertEquals(resize, CoverUrl.sized(resize));
        assertEquals("https://i.ytimg.com/vi/x/maxresdefault.jpg", CoverUrl.sized("https://i.ytimg.com/vi/x/maxresdefault.jpg"));
    }
}
