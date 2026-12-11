package dev.daylightstation.daylight.cap.mediaservice.shell;

import java.util.List;

/**
 * Where a row of the device picker goes (design sweep D18, speakers apart 2026-12-11): This phone on
 * top; then Screens and then Speakers, each with the ones playing (or paused) first and then the idle
 * ones, a row still being checked staying in its section until it answers; then one collapsed
 * "Unavailable · N" row that opens in place to the off ones. The device in use is never filed under
 * Off. Pure.
 */
final class PickerGroups {
    enum Group { LOCAL, PLAYING, IDLE, OFF }

    private PickerGroups() { }

    /** A screen's group from its answer ({@code null}: not answered yet). */
    static Group of(ScreenSnapshot.Reach reach, boolean current) {
        if (reach == null) return Group.IDLE;
        switch (reach) {
            case OFF: case NOT_ON: return current ? Group.IDLE : Group.OFF;
            case PLAYING_OR_PAUSED: return Group.PLAYING;
            default: return Group.IDLE;
        }
    }

    /**
     * Where a row of {@code g} goes in Available, given the groups of the rows already there
     * in order: after the last playing row for a playing one, at the end for the rest.
     */
    static int insertAt(List<Group> available, Group g) {
        if (g != Group.PLAYING) return available.size();
        int at = 0;
        for (int i = 0; i < available.size(); i++) if (available.get(i) == Group.PLAYING) at = i + 1;
        return at;
    }

    /** The collapsed row (its ▸ is the row's expand icon): "Unavailable · 7"; "" when none are off. */
    static String offLabel(int count) { return count <= 0 ? "" : "Unavailable · " + count; }

    /** The sheet's section headings, in order. */
    static final String THIS_PHONE = "This phone", SCREENS = "Screens", SPEAKERS = "Speakers";

    /** The sheet's sections, in order: this phone, the screens (TVs, tablets, displays), the hub speakers. */
    enum Section { PHONE, SCREENS, SPEAKERS }

    /** A row's section from its id and registry type (a headset hub is a speaker too). */
    static Section section(String id, String type) {
        if (TargetPicker.LOCAL.equals(id)) return Section.PHONE;
        return "speaker".equals(type == null ? "" : type.trim()) ? Section.SPEAKERS : Section.SCREENS;
    }

    /** A section's heading. */
    static String heading(Section s) {
        switch (s) {
            case PHONE: return THIS_PHONE;
            case SPEAKERS: return SPEAKERS;
            default: return SCREENS;
        }
    }

    /**
     * This phone's own row line, as a screen's says what it is doing: the title playing here ("Fostering… ·
     * paused" when paused), else "Nothing playing".
     */
    static String phoneLine(String title, boolean playing) {
        String t = title == null ? "" : title.trim();
        if (t.isEmpty()) return "Nothing playing";
        return playing ? t : t + " \u00b7 paused";
    }
}
