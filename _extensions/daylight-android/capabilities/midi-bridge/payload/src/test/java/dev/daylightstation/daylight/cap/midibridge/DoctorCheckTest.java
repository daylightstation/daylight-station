package dev.daylightstation.daylight.cap.midibridge;

import static org.junit.Assert.*;

import org.junit.Test;

public class DoctorCheckTest {
    /** Every layer passing. */
    static DoctorCheck healthy() {
        DoctorCheck c = new DoctorCheck();
        c.jamcorderUp = true;
        c.pianoOnUsb = true;
        c.bleConnected = true;
        c.jamcorderSeesTablet = true;
        c.echo = DoctorCheck.ECHO_OK;
        c.pageVisible = true;
        c.pageSubscribed = true;
        c.pageLastFrameAgoMs = 800;
        return c;
    }

    @Test public void allLayersPassingIsOk() {
        assertEquals("ok", DoctorCheck.verdictOf(healthy()));
    }

    @Test public void theFirstFailingLayerIsTheVerdict() {
        DoctorCheck c = healthy();
        c.jamcorderUp = false;
        c.pianoOnUsb = null;
        c.echo = DoctorCheck.ECHO_TIMEOUT;
        assertEquals("jamcorder-unreachable", DoctorCheck.verdictOf(c));
    }

    @Test public void pianoOffUsbWithHealthyBluetoothIsPianoOffUsbNotABluetoothFault() {
        DoctorCheck c = healthy();
        c.pianoOnUsb = false;
        c.echo = DoctorCheck.ECHO_TIMEOUT;   // the probe dies at the router
        assertEquals("piano-off-usb", DoctorCheck.verdictOf(c));
        assertFalse(DoctorCheck.fixable(DoctorCheck.verdictOf(c)));
        assertEquals("Turn the piano off and on again.", DoctorCheck.advice("piano-off-usb"));
    }

    @Test public void bluetoothVerdicts() {
        DoctorCheck down = healthy();
        down.bleConnected = false;
        assertEquals("ble-down", DoctorCheck.verdictOf(down));
        DoctorCheck noClient = healthy();
        noClient.jamcorderSeesTablet = false;
        assertEquals("ble-zombie", DoctorCheck.verdictOf(noClient));
        DoctorCheck noEcho = healthy();
        noEcho.echo = DoctorCheck.ECHO_NOT_SENT;
        assertEquals("ble-zombie", DoctorCheck.verdictOf(noEcho));
    }

    @Test public void noRouterAddressSkipsTheFirstTwoLayers() {
        DoctorCheck c = healthy();
        c.jamcorderUp = null;
        c.pianoOnUsb = null;
        c.jamcorderSeesTablet = null;
        assertEquals("ok", DoctorCheck.verdictOf(c));
    }

    @Test public void aVisiblePageThatStoppedPollingIsDeafAndAHiddenOneIsNotJudged() {
        DoctorCheck c = healthy();
        c.pageLastFrameAgoMs = DoctorCheck.PAGE_STALE_MS + 1;
        assertEquals("page-deaf", DoctorCheck.verdictOf(c));
        c.pageLastFrameAgoMs = 500;
        c.pageSubscribed = false;
        assertEquals("page-deaf", DoctorCheck.verdictOf(c));
        c.pageVisible = false;
        assertEquals("ok", DoctorCheck.verdictOf(c));
    }
}
