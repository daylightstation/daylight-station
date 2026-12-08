package dev.daylightstation.daylight.cap.mediaservice.shell;

import static org.junit.Assert.*;

import java.util.Arrays;
import java.util.Collections;

import org.junit.Test;

/** Now playing as the device surface (DeviceSurface): the controls row per target, the header line, Switch's choices. */
public class DeviceSurfaceTest {
    @Test public void theKindComesFromRemotePadAndSpeaker() {
        assertEquals(DeviceSurface.Kind.PHONE, DeviceSurface.kind(false, false, false));
        assertEquals(DeviceSurface.Kind.SCREEN, DeviceSurface.kind(true, true, false));
        assertEquals("a target that locks input is a speaker", DeviceSurface.Kind.SPEAKER, DeviceSurface.kind(true, false, false));
        assertEquals("a speaker by type, before its session answers", DeviceSurface.Kind.SPEAKER, DeviceSurface.kind(true, true, true));
        assertEquals(DeviceSurface.Kind.SCREEN, DeviceSurface.kind(true, NowPlayingActivity.padOffered(true, ""),
                NowPlayingActivity.speakerTarget("shield-tv", "livingroom-tv")));
        assertEquals(DeviceSurface.Kind.SPEAKER, DeviceSurface.kind(true, NowPlayingActivity.padOffered(true, "shuffle,input"),
                NowPlayingActivity.speakerTarget("", "office-hub")));
    }

    @Test public void aScreenHasTheRowWithTheDpad() {
        DeviceSurface.Controls c = DeviceSurface.controls(DeviceSurface.Kind.SCREEN);
        assertTrue(c.row);
        assertTrue(c.pad);
        assertTrue(c.volumeKeys);
    }

    @Test public void aSpeakerHasNoRowOnlyTheVolumeKeys() {
        DeviceSurface.Controls c = DeviceSurface.controls(DeviceSurface.Kind.SPEAKER);
        assertFalse(c.row);
        assertFalse(c.pad);
        assertTrue(c.volumeKeys);
    }

    @Test public void thisPhoneHasNoDeviceControls() {
        DeviceSurface.Controls c = DeviceSurface.controls(DeviceSurface.Kind.PHONE);
        assertFalse(c.row);
        assertFalse(c.pad);
        assertFalse(c.volumeKeys);
    }

    @Test public void theHeaderSaysWhatTheTargetIsDoing() {
        DeviceSurface.Kind tv = DeviceSurface.Kind.SCREEN, phone = DeviceSurface.Kind.PHONE;
        assertEquals("Playing", DeviceSurface.reachLine(tv, "PLAYING_OR_PAUSED", true, true, true, false));
        assertEquals("Paused", DeviceSurface.reachLine(tv, "PLAYING_OR_PAUSED", true, true, false, false));
        assertEquals("Ready", DeviceSurface.reachLine(tv, "IDLE", true, false, false, false));
        assertEquals("Off", DeviceSurface.reachLine(tv, "OFF", true, false, false, false));
        assertEquals("Off", DeviceSurface.reachLine(tv, "NOT_ON", true, false, false, false));
        assertEquals("Unreachable", DeviceSurface.reachLine(tv, "UNREACHABLE", true, false, false, false));
        assertEquals("Unreachable", DeviceSurface.reachLine(tv, "ERROR", true, false, false, false));
        assertEquals("Checking…", DeviceSurface.reachLine(tv, "", true, false, false, false));
        assertEquals("Connecting…", DeviceSurface.reachLine(tv, "", false, false, false, false));
        assertEquals("a cast in flight", "Starting…", DeviceSurface.reachLine(tv, "IDLE", true, false, false, true));
        assertEquals("a cast to an off screen", "Waking…", DeviceSurface.reachLine(tv, "OFF", true, false, false, true));
        assertEquals("Idle", DeviceSurface.reachLine(phone, "", true, false, false, false));
        assertEquals("Playing", DeviceSurface.reachLine(phone, "", true, true, true, false));
    }

    @Test public void switchingWhileThePhonePlaysOffersMoveThenControl() {
        boolean move = DeviceSurface.canMove(true, true, false, false);
        assertTrue(move);
        assertEquals(Arrays.asList(DeviceSurface.Choice.MOVE, DeviceSurface.Choice.CONTROL), DeviceSurface.switchChoices(false, move));
    }

    @Test public void switchingWithNothingPlayingJustControls() {
        boolean paused = DeviceSurface.canMove(true, false, false, false);
        assertFalse(paused);
        assertEquals(Collections.singletonList(DeviceSurface.Choice.CONTROL), DeviceSurface.switchChoices(false, paused));
        assertFalse("this phone to this phone moves nothing", DeviceSurface.canMove(true, true, true, false));
        assertFalse("a screen to another screen: the hand-off moves only this phone's queue", DeviceSurface.canMove(false, true, false, false));
    }

    @Test public void aScreensTextItemCanMoveBackToThePhone() {
        assertTrue(DeviceSurface.canMove(false, false, true, true));
        assertFalse(DeviceSurface.canMove(false, false, true, false));
    }

    @Test public void theSameTargetOffersNothing() {
        assertTrue(DeviceSurface.switchChoices(true, true).isEmpty());
        assertTrue(DeviceSurface.switchChoices(true, false).isEmpty());
    }

    @Test public void moveToIsInTheQueueMenuOnlyWhileThisPhonePlays() {
        assertTrue(DeviceSurface.moveOffered(false, true));
        assertFalse(DeviceSurface.moveOffered(false, false));
        assertFalse(DeviceSurface.moveOffered(true, true));
    }

    @Test public void searchIsScopedToADeviceNotToThisPhone() {
        assertTrue(DeviceSurface.scopedSearch(DeviceSurface.Kind.SCREEN));
        assertTrue(DeviceSurface.scopedSearch(DeviceSurface.Kind.SPEAKER));
        assertFalse(DeviceSurface.scopedSearch(DeviceSurface.Kind.PHONE));
    }
}
