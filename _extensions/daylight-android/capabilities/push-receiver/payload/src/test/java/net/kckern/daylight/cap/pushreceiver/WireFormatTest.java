package net.kckern.daylight.cap.pushreceiver;

import static org.junit.Assert.*;

import org.json.JSONObject;
import org.junit.Test;

public class WireFormatTest {
    @Test public void anAckCarriesWhatWasShownAndWhy() throws Exception {
        JSONObject a = new JSONObject(WireFormat.ack("n1", "heads-up", "full-screen", "fsi_not_granted"));
        assertEquals("push.ack", a.getString("type"));
        assertEquals("n1", a.getString("id"));
        assertEquals("heads-up", a.getString("rendered"));
        assertEquals("full-screen", a.getString("requested"));
        assertEquals("fsi_not_granted", a.getString("reason"));
        assertTrue(new JSONObject(WireFormat.ack("n1", "passive", null, null)).isNull("reason"));
    }

    @Test public void readsTheThreeFramesFromHome() throws Exception {
        WireFormat.Incoming n = WireFormat.parse(new JSONObject().put("type", "push.notification")
                .put("notification", new JSONObject().put("id", "abc-1").put("title", "T")).toString());
        assertEquals(WireFormat.NOTIFICATION, n.type);
        assertEquals("abc-1", n.key);
        assertEquals("T", n.notification.getString("title"));
        assertEquals("abc-1", WireFormat.parse("{\"type\":\"push.cancel\",\"id\":\"abc-1\"}").key);
        WireFormat.Incoming d = WireFormat.parse("{\"type\":\"push.dismiss\",\"tag\":\"approval:7\"}");
        assertEquals(WireFormat.DISMISS, d.type);
        assertEquals("approval:7", d.key);
    }

    @Test public void refusesAnythingElse() {
        assertNull(WireFormat.parse(null));
        assertNull(WireFormat.parse("[]"));
        assertNull(WireFormat.parse("{\"type\":\"push.hello\"}"));
        assertNull(WireFormat.parse("{\"type\":\"push.notification\"}"));
        assertNull(WireFormat.parse("{\"type\":\"push.cancel\",\"id\":\"a b\"}"));
        assertNull(WireFormat.parse("{\"type\":\"push.dismiss\"}"));
        StringBuilder big = new StringBuilder("{\"type\":\"push.cancel\",\"id\":\"a\",\"x\":\"");
        while (big.length() < 70_000) big.append('x');
        assertNull(WireFormat.parse(big.append("\"}").toString()));
    }

    @Test public void theRequestedLevelFollowsImportanceAndUrgency() throws Exception {
        assertEquals("heads-up", PushRenderer.requested(new JSONObject().put("presentation", new JSONObject().put("importance", "high"))));
        assertEquals("heads-up", PushRenderer.requested(new JSONObject().put("urgency", "critical")));
        assertEquals("passive", PushRenderer.requested(new JSONObject().put("urgency", "normal")));
        assertEquals("passive", PushRenderer.requested(null));
    }

    @Test public void busUrlFollowsTheBackendScheme() {
        assertEquals("wss://home.example/ws", WebSocketTransport.busUrl("https://home.example"));
        assertEquals("ws://10.0.0.5:3111/ws", WebSocketTransport.busUrl("http://10.0.0.5:3111"));
        assertNull(WebSocketTransport.busUrl(""));
    }
}
