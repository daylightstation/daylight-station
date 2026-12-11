package dev.daylightstation.daylight.cap.mediaservice.shell;

import java.util.Arrays;
import java.util.Collections;
import java.util.List;

/**
 * Now playing as the device surface (ops spec 2026-12-07, phone device surface): one target at a
 * time, named in the header with what it is doing, a Switch chip, and under the deck the
 * device's own controls. The rules are here, apart from the views, so they can be tested.
 *
 * <p>Under the names and the status line: the control zone (the player face, or for a screen
 * the D-pad face in the same box). A screen's D-pad toggle is in the header, in search's place;
 * Vol − / Vol + sit under the context block while the pad is up (NowPlayingFrame). Power is ⋮'s.
 */
final class DeviceSurface {
    private DeviceSurface() { }

    /** What the target is: this phone, a screen (takes D-pad input), or a speaker (no input). */
    enum Kind { PHONE, SCREEN, SPEAKER }

    /**
     * The target's kind. {@code padOffered} is NowPlayingActivity.padOffered (a remote target that does not
     * lock "input"); {@code speaker} is NowPlayingActivity.speakerTarget (its registry type, or its id prefix).
     */
    static Kind kind(boolean remote, boolean padOffered, boolean speaker) {
        if (!remote) return Kind.PHONE;
        return padOffered && !speaker ? Kind.SCREEN : Kind.SPEAKER;
    }

    /** Where a target's Vol + / Vol − go: nowhere, home's hardware step (a screen), or its session (a speaker). */
    enum VolumePath { NONE, HOME_STEP, SESSION }

    /**
     * The device's own controls. {@code pad}: the control zone has a D-pad face and the switch is drawn
     * under the rail; {@code power}: the rail's power button (home toggles it); {@code volume}: the rail's
     * Vol − / Vol +, sent by {@code volumePath}; {@code volumeKeys}: the hardware volume keys set the target's
     * volume (nothing drawn for them). {@code rail}: the rail is drawn at all.
     */
    static final class Controls {
        final boolean pad, power, volume, volumeKeys, rail;
        final VolumePath volumePath;
        Controls(boolean pad, boolean power, VolumePath volumePath, boolean volumeKeys) {
            this.pad = pad;
            this.power = power;
            this.volumePath = volumePath;
            this.volume = volumePath != VolumePath.NONE;
            this.volumeKeys = volumeKeys;
            this.rail = power || volume;
        }
    }

    /**
     * What a target offers. {@code power} is home's screen list's ("device", "screen", or empty for none);
     * {@code homeVolume}: that list says its hardware level steps. A screen: the D-pad, and the rail's
     * buttons only where home said so. A speaker: no D-pad and no power; its volume is the playback hub's,
     * always there, through its session (the same path as the volume keys). This phone: none of it.
     */
    static Controls controls(Kind kind, String power, boolean homeVolume) {
        switch (kind) {
            case SCREEN: return new Controls(true, powerKnown(power), homeVolume ? VolumePath.HOME_STEP : VolumePath.NONE, true);
            case SPEAKER: return new Controls(false, false, VolumePath.SESSION, true);
            default: return new Controls(false, false, VolumePath.NONE, false);
        }
    }

    /** The power kinds home names; anything else is no power button. */
    static boolean powerKnown(String power) {
        return "device".equals(power) || "screen".equals(power);
    }

    /**
     * Which faces the control zone holds, as View visibilities {player, pad}. With a D-pad the face that is
     * not up is INVISIBLE, never GONE: it keeps its share of the zone's height, so the zone is as tall as the
     * taller face whichever is up and nothing under it (the rail, the switch) moves. Without one the pad is
     * GONE and the zone is the player face.
     */
    static int[] faces(boolean hasPad, boolean padUp) {
        final int visible = 0, invisible = 4, gone = 8;   // View.VISIBLE, INVISIBLE, GONE
        if (!hasPad) return new int[] { visible, gone };
        return padUp ? new int[] { invisible, visible } : new int[] { visible, invisible };
    }

    /**
     * The face the zone turns to by itself, or null to leave it. A screen that becomes off or idle with
     * nothing loaded (the bare deck) opens the D-pad: there is nothing for the player to press. When
     * something loads, a pad the zone opened by itself goes back to the player; a pad the person chose
     * stays. Only on a change of bareness, so a person's own switch is never overruled while it lasts.
     */
    static Boolean autoFace(Kind kind, boolean wasBare, boolean bare, boolean padUp, boolean padAuto) {
        if (kind != Kind.SCREEN || wasBare == bare) return null;
        if (bare) return padUp ? null : Boolean.TRUE;
        return padUp && padAuto ? Boolean.FALSE : null;
    }

    /**
     * The ⋮ sheet's power row for a screen (power moved off the bare rail button, 2026-12-10): "Turn on Office
     * Screen" while it is off or not on, else "Turn off Office Screen…", which asks first (see {@link #powerOffAsk}).
     */
    static String powerRow(String name, String reach) {
        return offReach(reach) ? "Turn on " + name : "Turn off " + name + "\u2026";
    }

    /** Turning off asks; turning on does not (nothing stops for anyone). */
    static boolean powerAsks(String reach) { return !offReach(reach); }

    /** The confirmation that names the screen and says what turning it off does. */
    static String powerOffAsk(String name) {
        return "Turn off " + name + "? Playback stops there.";
    }

    private static boolean offReach(String reach) { return "OFF".equals(reach) || "NOT_ON".equals(reach); }

    /** What the status line says while a power press is out. */
    static String powerAsking(String name) {
        return "Switching " + name + "…";
    }

    /**
     * What the status line says when home answered the power button: the state it turned it to, that it is
     * still switching (no answer in time: a TV's power can take a minute to confirm), that a call holds it,
     * or home's own words for the failure.
     */
    static String powerLine(String name, boolean accepted, Boolean on, String code, String error) {
        if ("no_answer".equals(code)) return name + " is still switching";
        if ("DEVICE_BUSY".equals(code)) return name + " is in a call";
        if (!accepted) {
            String why = error == null ? "" : error.trim();
            return why.isEmpty() ? "Couldn't switch " + name : "Couldn't switch " + name + ": " + why;
        }
        if (on == null) return name + " switched";
        return name + (on ? " is on" : " is off");
    }

    /** What the status line says after Vol + / Vol −: the level it landed on, or why it did not. */
    static String volumeLine(String name, boolean accepted, int level, String error) {
        if (accepted && level >= 0) return "Volume " + level + " on " + name;
        if (accepted) return "Volume changed on " + name;
        String why = error == null ? "" : error.trim();
        return why.isEmpty() ? "Couldn't change the volume on " + name : "Couldn't change the volume on " + name + ": " + why;
    }

    /**
     * The header's state line: what the target is doing. {@code reach} is the remote player's reach (a
     * ScreenSnapshot.Reach name, "" before the first answer); {@code connected}: a controller answers.
     */
    static String reachLine(Kind kind, String reach, boolean connected, boolean hasItem, boolean playing, boolean starting) {
        String r = reach == null ? "" : reach;
        boolean off = "OFF".equals(r) || "NOT_ON".equals(r);
        if (starting) return off ? "Waking…" : "Starting…";
        if (!connected) return "Connecting…";
        if (hasItem) return playing ? "Playing" : "Paused";
        if (kind == Kind.PHONE) return "Idle";
        if (off) return "Off";
        if ("UNREACHABLE".equals(r) || "ERROR".equals(r)) return "Unreachable";
        // The Devices tile's word (DeviceState.READY): it answers and nothing is loaded.
        if ("IDLE".equals(r) || "PLAYING_OR_PAUSED".equals(r)) return "Ready";
        return "Checking…";
    }

    /** What a pick in the Switch picker can do: move what plays to the picked device, or only control it. */
    enum Choice { MOVE, CONTROL }

    /**
     * Whether what is here can be moved to the picked target: this phone's item, playing or paused, to a
     * screen or speaker (QueueVerbs.handOff: a paused one stays paused there); or a screen's text item back
     * to this phone (the hand-back, {@code handBackReady}).
     */
    static boolean canMove(boolean fromPhone, boolean itemHere, boolean toPhone, boolean handBackReady) {
        if (fromPhone) return itemHere && !toPhone;
        return toPhone && handBackReady;
    }

    /**
     * The choices a Switch pick offers. The same target: none (nothing changes). Something that can move:
     * "Move playback here" first, then "Just control it". Otherwise just control it, with no question asked.
     */
    static List<Choice> switchChoices(boolean sameTarget, boolean canMove) {
        if (sameTarget) return Collections.emptyList();
        return canMove ? Arrays.asList(Choice.MOVE, Choice.CONTROL) : Collections.singletonList(Choice.CONTROL);
    }

    /**
     * The queue's ⋮ offers "Move to…" while this phone has an item, playing or paused (the hand-off
     * moves only this phone's queue; a paused one stays paused there).
     */
    static boolean moveOffered(boolean remote, boolean itemHere) {
        return !remote && itemHere;
    }

    /** The header's search: scoped to the target (a tapped result plays there), or this phone's own search. */
    static boolean scopedSearch(Kind kind) {
        return kind != Kind.PHONE;
    }
}
