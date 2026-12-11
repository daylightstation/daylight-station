package dev.daylightstation.daylight.cap.mediaservice.shell;

import static org.junit.Assert.*;

import org.junit.Test;

/** Where a video plays at a quality (playback context plan 2, Task 15). */
public class QualityRequestsTest {
    static final String REQUEST = "https://home.example/api/v1/stream/plex:41?quality=auto&session=daylight-phone";
    static final String FILE = "https://home.example/api/v1/proxy/plex/library/parts/41/1/file.mp4";

    @Test public void aRungIsTheRequestAtThatQuality_namingANewSession() {
        QualityRequests.Plan p = QualityRequests.plan(FILE, false, null, REQUEST, "240p", "hls", "s-1");
        assertEquals("https://home.example/api/v1/stream/plex:41?quality=240&session=daylight-phone", p.request);
        assertEquals(p.request + "&streamSession=s-1", p.url);
        assertEquals("s-1", p.session);
        assertEquals(QualityRequests.HLS, p.mime);
    }

    @Test public void audioOnlyIsAQualityToo_andDashIsNamed() {
        assertTrue(QualityRequests.plan(FILE, false, null, REQUEST, "audio", null, "s").request.contains("quality=audio"));
        assertEquals(QualityRequests.DASH, QualityRequests.plan(FILE, false, null, REQUEST, "480", "dash", "s").mime);
    }

    @Test public void autoIsTheAnswersOwnAddress() {
        QualityRequests.Plan file = QualityRequests.plan(FILE, false, "video/mp4", REQUEST, "auto", null, "s");
        assertEquals(FILE, file.url);
        assertNull(file.request);
        assertNull(file.session);
        assertEquals("video/mp4", file.mime);
        String stream = "https://home.example/api/v1/stream/plex:41?session=daylight-phone";
        QualityRequests.Plan s = QualityRequests.plan(stream, true, QualityRequests.HLS, REQUEST, "auto", null, "s-2");
        assertEquals(stream + "&streamSession=s-2", s.url);
        assertEquals(stream, s.request);
    }

    @Test public void anItemWithNoQualityRequestCannot() {
        assertNull(QualityRequests.plan(FILE, false, null, "", "240", "hls", "s"));
        assertNull(QualityRequests.plan(FILE, false, null, REQUEST, "123", "hls", "s"));
    }

    @Test public void theQualityValueIsReplacedOrAdded_andNothingElseMoves() {
        assertEquals("/s/a?x=1&quality=720&y=2", QualityRequests.withQuality("/s/a?x=1&quality=auto&y=2", "720"));
        assertEquals("/s/a?quality=720", QualityRequests.withQuality("/s/a", "720"));
        assertEquals("/s/a?quality=720&x=1", QualityRequests.withQuality("/s/a?x=1", "720"));
    }
}
