package dev.daylightstation.daylight.cap.webviewhost.shell;

import static org.junit.Assert.*;

import dev.daylightstation.daylight.api.KioskHost;

import org.junit.Test;

public class KioskActivityContractTest {
    @Test public void theClassNameThePayloadAndLockdownUseIsThisClass() {
        assertEquals("dev.daylightstation.daylight.cap.webviewhost.shell.KioskActivity", KioskActivity.class.getName());
    }

    @Test public void itIsAKioskHostPublishedUnderTheContractName() {
        assertTrue(KioskHost.class.isAssignableFrom(KioskActivity.class));
        assertEquals("kiosk-activity", KioskHost.COMPONENT);
    }
}
