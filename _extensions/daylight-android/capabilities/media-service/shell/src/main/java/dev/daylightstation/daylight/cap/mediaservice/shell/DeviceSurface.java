package dev.daylightstation.daylight.cap.mediaservice.shell;

import java.util.Arrays;
import java.util.Collections;
import java.util.List;

/**
 * Now playing as the device surface (ops spec 2026-12-07, phone device surface): one target at a
 * time, named in the header with what it is doing, a Switch chip, and under the transport the
 * device's own controls. The rules are here, apart from the views, so they can be tested.
 *
 * <p>A speaker and a screen use the same layout. The only difference is the controls row: a
 * screen has the D-pad; a speaker's volume is the phone's hardware keys, so it has no row.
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

    /**
     * The device controls row under the transport. {@code row}: the row is drawn at all; {@code pad}: it has
     * the D-pad button (the pad opens inline under it); {@code volumeKeys}: the hardware volume keys set the
     * target's volume (nothing drawn for it).
     */
    static final class Controls {
        final boolean row, pad, volumeKeys;
        Controls(boolean row, boolean pad, boolean volumeKeys) { this.row = row; this.pad = pad; this.volumeKeys = volumeKeys; }
    }

    static Controls controls(Kind kind) {
        switch (kind) {
            case SCREEN: return new Controls(true, true, true);
            case SPEAKER: return new Controls(false, false, true);
            default: return new Controls(false, false, false);
        }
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
     * Whether what plays can be moved to the picked target: this phone playing, to a screen or speaker
     * (QueueVerbs.handOff); or a screen's text item back to this phone (the hand-back, {@code handBackReady}).
     */
    static boolean canMove(boolean fromPhone, boolean playingHere, boolean toPhone, boolean handBackReady) {
        if (fromPhone) return playingHere && !toPhone;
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

    /** The queue's ⋮ offers "Move to…" while this phone plays (the hand-off moves only this phone's queue). */
    static boolean moveOffered(boolean remote, boolean playingHere) {
        return !remote && playingHere;
    }

    /** The header's search: scoped to the target (a tapped result plays there), or this phone's own search. */
    static boolean scopedSearch(Kind kind) {
        return kind != Kind.PHONE;
    }
}
