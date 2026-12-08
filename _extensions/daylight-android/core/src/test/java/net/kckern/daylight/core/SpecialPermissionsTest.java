package net.kckern.daylight.core;

import static org.junit.Assert.*;

import org.junit.Test;

public class SpecialPermissionsTest {
    @Test public void anEntryCarriesWhatItIsForWhereItsDataGoesAndWhetherItCanBeTurnedOff() {
        SpecialPermissions p = SpecialPermissions.parse("[{\"id\":\"nfc\",\"check\":\"nfcOn\",\"label\":\"NFC\","
                + "\"why\":\"Read stickers.\",\"uses\":\"Tap a sticker to run it.\",\"sendsTo\":\"Your home server only.\","
                + "\"switch\":true,\"capability\":\"nfc-tap\"},"
                + "{\"id\":\"battery\",\"check\":\"batteryUnrestricted\",\"label\":\"Unrestricted battery\","
                + "\"why\":\"Doze.\",\"uses\":\"Notifications arrive in time.\",\"sendsTo\":\"Stays on this phone.\","
                + "\"switch\":false,\"capability\":\"push-receiver\"}]");
        SpecialPermissions.Entry nfc = p.byId("nfc");
        assertEquals("Tap a sticker to run it.", nfc.uses);
        assertEquals("Your home server only.", nfc.sendsTo);
        assertTrue(nfc.switchable);
        assertEquals("nfc-tap", nfc.capability);
        SpecialPermissions.Entry battery = p.byId("battery");
        assertEquals("Stays on this phone.", battery.sendsTo);
        assertFalse(battery.switchable);
    }

    @Test public void anEntryWithoutTheNewFieldsReadsAsEmptyAndNotSwitchable() {
        SpecialPermissions.Entry e = SpecialPermissions.parse("[{\"id\":\"nfc\",\"check\":\"nfcOn\"}]").byId("nfc");
        assertEquals("", e.uses);
        assertEquals("", e.sendsTo);
        assertFalse(e.switchable);
    }

    @Test public void aFeatureIsOnUntilItsSwitchIsSetOff() throws Exception {
        SettingsRegistry s = new SettingsRegistry(new java.io.File(java.nio.file.Files.createTempDirectory("sp").toFile(), "settings.json"));
        assertEquals("feature.nfc.on", SpecialPermissions.switchKey("nfc"));
        assertTrue("no switch declared: the feature cannot be turned off", SpecialPermissions.switchedOn(s, "nfc"));
        s.declare(SpecialPermissions.switchKey("nfc"), SettingsRegistry.Type.BOOLEAN, true);
        assertTrue(SpecialPermissions.switchedOn(s, "nfc"));
        s.set(SpecialPermissions.switchKey("nfc"), false);
        assertFalse(SpecialPermissions.switchedOn(s, "nfc"));
    }
}
