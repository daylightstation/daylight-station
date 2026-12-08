package dev.daylightstation.daylight.cap.pushreceiver;

import static org.junit.Assert.*;

import org.junit.Test;

public class ChannelPlanTest {
    @Test public void aFamilyIsTheProducersChannelSlugged() {
        assertEquals("donow-approvals", ChannelPlan.family("DoNow approvals"));
        assertEquals("calendar", ChannelPlan.family("Calendar"));
        assertEquals("tv-wake", ChannelPlan.family("  TV / wake!! "));
    }

    @Test public void noUsableChannelIsGeneral() {
        assertEquals("general", ChannelPlan.family(null));
        assertEquals("general", ChannelPlan.family(""));
        assertEquals("general", ChannelPlan.family("!!!"));
        assertEquals("general", ChannelPlan.family("null"));
    }

    @Test public void aLongFamilyIsCutWithoutATrailingDash() {
        String f = ChannelPlan.family("abcdefghij abcdefghij abcdefghij abcdefghij");
        assertTrue(f.length() <= 32);
        assertFalse(f.endsWith("-"));
    }

    @Test public void channelIdsPerFamilyAndTier() {
        assertEquals("push-calendar-low", ChannelPlan.channelId("calendar", ChannelPlan.Tier.LOW));
        assertEquals("push-calendar-alert", ChannelPlan.channelId("calendar", ChannelPlan.Tier.ALERT));
        assertEquals("push-calendar-alert-mute", ChannelPlan.channelId("calendar", ChannelPlan.Tier.ALERT_MUTE));
        assertEquals("push-calendar-alarm", ChannelPlan.channelId("calendar", ChannelPlan.Tier.ALARM));
        assertEquals("push-calendar", ChannelPlan.groupId("calendar"));
    }

    @Test public void twoFamiliesNeverShareAChannel() {
        assertNotEquals(ChannelPlan.channelId(ChannelPlan.family("Calendar"), ChannelPlan.Tier.ALERT),
                ChannelPlan.channelId(ChannelPlan.family("DoNow approvals"), ChannelPlan.Tier.ALERT));
    }

    @Test public void theTierFollowsLevelAndSound() {
        assertEquals(ChannelPlan.Tier.LOW, ChannelPlan.tier("passive", "alarm"));
        assertEquals(ChannelPlan.Tier.ALERT, ChannelPlan.tier("heads-up", "default"));
        assertEquals(ChannelPlan.Tier.ALERT_MUTE, ChannelPlan.tier("wake", "none"));
        assertEquals(ChannelPlan.Tier.ALARM, ChannelPlan.tier("full-screen", "alarm"));
        assertFalse(ChannelPlan.Tier.LOW.high());
        assertTrue(ChannelPlan.Tier.ALERT_MUTE.high());
    }

    @Test public void theFamilyLabelIsTheProducersWords() {
        assertEquals("DoNow approvals", ChannelPlan.familyLabel("DoNow approvals"));
        assertEquals("General", ChannelPlan.familyLabel(null));
        assertEquals("General", ChannelPlan.familyLabel("!!!"));
    }
}
