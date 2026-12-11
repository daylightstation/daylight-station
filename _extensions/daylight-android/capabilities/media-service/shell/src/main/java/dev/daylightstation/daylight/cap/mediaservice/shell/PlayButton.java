package dev.daylightstation.daylight.cap.mediaservice.shell;

/**
 * The detail pages' split play button (season and episode pages), as words: one pill in two parts.
 * The left part is the action (▶ "Resume episode 12" and, in 13 sp, "5 min left · 2×"); tapping it
 * plays on the target. The right part is the target chip (an icon, "This phone" or "Office", ▾); tapping
 * it picks the target and does not play. Pure: where it plays, what the chip says, what fits, and what
 * TalkBack reads.
 *
 * <p>Where it plays ({@link #resolve}): a Browse scoped to a screen plays there; else the target picked
 * on this page; else the screen the phone is controlling now (the remote session the mini player
 * shows); else the last target picked on a chip, if that screen is not known to be off; else this
 * phone. A screen known to be off is passed over, and the chip says so ("Office Screen is off").
 */
final class PlayButton {
    static final String PHONE = TargetPicker.LOCAL;
    static final String PHONE_NAME = "This phone";

    private static final String DOT = " · ";

    // ── the measures (dp): the left part, the divider, the chip ──

    /** The left part: its start padding, the glyph, the glyph's gap, the gap before the detail, its end padding. */
    static final int PAD_DP = 16, GLYPH_DP = 20, GLYPH_GAP_DP = 8, DETAIL_GAP_DP = 8, END_PAD_DP = 12;
    /** The chip: the divider (1 dp of 20 % ink), its padding, the icon and its gap, the ▾. */
    static final int DIVIDER_DP = 1, CHIP_PAD_DP = 10, ICON_DP = 18, ICON_GAP_DP = 4, CARET_DP = 16;
    /** The chip never goes below a touch target. */
    static final int CHIP_MIN_DP = 48;

    private PlayButton() { }

    /** What is known of a screen: answering, off (or not on), or not known (no fresh answer). */
    enum Reach { ON, OFF, UNKNOWN }

    /** A candidate target: an id ("" for none), its name, its short name ("" for none), and what is known of it. */
    static final class Candidate {
        final String id, name, shortName;
        final Reach reach;

        Candidate(String id, String name, Reach reach) { this(id, name, "", reach); }

        /** {@code shortName}: devices.yml {@code short_name} as the screens list carries it ("Piano"), or "". */
        Candidate(String id, String name, String shortName, Reach reach) {
            this.id = id == null ? "" : id;
            this.name = name == null || name.trim().isEmpty() ? this.id : name.trim();
            this.shortName = shortName == null ? "" : shortName.trim();
            this.reach = reach == null ? Reach.UNKNOWN : reach;
        }

        static Candidate none() { return new Candidate("", "", Reach.UNKNOWN); }
    }

    /** Where the button plays: the target, its name, its short name ("" for none), and why a screen was passed over ("" for none). */
    static final class Target {
        final String id, name, shortName, notice;

        Target(String id, String name, String notice) { this(id, name, "", notice); }

        Target(String id, String name, String shortName, String notice) {
            this.id = id;
            this.name = name;
            this.shortName = shortName == null ? "" : shortName;
            this.notice = notice == null ? "" : notice;
        }

        boolean phone() { return PHONE.equals(id); }
    }

    /**
     * @param scoped     a Browse opened for one screen (its target, kept as it was: never passed over)
     * @param picked     picked on this page's chip
     * @param controlling the screen the phone controls now (the mini player's remote session)
     * @param remembered the last pick on any chip (the app's prefs)
     */
    static Target resolve(Candidate scoped, Candidate picked, Candidate controlling, Candidate remembered) {
        if (scoped != null && !scoped.id.isEmpty()) return new Target(scoped.id, scoped.name, scoped.shortName, "");
        String notice = "";
        for (Candidate c : new Candidate[] { picked, controlling, remembered }) {
            if (c == null || c.id.isEmpty()) continue;
            if (PHONE.equals(c.id)) return new Target(PHONE, PHONE_NAME, notice);
            if (c.reach == Reach.OFF) {
                if (notice.isEmpty()) notice = off(c.name);
                continue;
            }
            return new Target(c.id, c.name, c.shortName, notice);
        }
        return new Target(PHONE, PHONE_NAME, notice);
    }

    /** "Office Screen is off". */
    static String off(String name) { return name + " is off"; }

    /** At the tap, the screen did not answer: this phone plays, and says why ("Office Screen is off · playing here"). */
    static String offAtTap(String name, boolean unreachable) {
        return name + (unreachable ? " can't be reached" : " is off") + DOT + "playing here";
    }

    // ── the chip's words ──

    /**
     * A screen's short name: its configured one (devices.yml {@code short_name}: "Piano" for "Piano
     * Tablet") when it has one, else {@link #shortName(String)}'s guess.
     */
    static String shortName(String name, String configured) {
        String c = configured == null ? "" : configured.trim();
        return c.isEmpty() ? shortName(name) : c;
    }

    /** The guess at a short name: "Office Screen" → "Office", "Living Room TV" → "Living Room"; the name if nothing is left. */
    static String shortName(String name) {
        String n = name == null ? "" : name.trim();
        String s = n.replaceFirst("(?i)\\s+(screen|tv|display)$", "").trim();
        return s.isEmpty() ? n : s;
    }

    /** The chip's names, longest first, down to none (the icon and ▾ alone): "This phone", "Phone", "". */
    static String[] chipNames(Target t) {
        if (t.phone()) return new String[] { PHONE_NAME, "Phone", "" };
        return new String[] { shortName(t.name, t.shortName), "" };
    }

    /** What TalkBack reads for the chip: "Playing on Office Screen. Change device". */
    static String chipSpoken(Target t) {
        return "Playing on " + spokenName(t) + ". Change device";
    }

    /** What TalkBack reads for the action: "Resume episode 12, 5 minutes left, at 2 times, on Office Screen". */
    static String actionSpoken(ItemPage.Words w, Target t) {
        return t == null ? w.spoken : w.spoken + ", on " + spokenName(t);
    }

    private static String spokenName(Target t) { return t.phone() ? "this phone" : t.name; }

    // ── what fits ──

    /** The widths of the words as drawn (the action at 15 sp bold, the detail at 13 sp, the chip's name). */
    interface Measure {
        float head(String s);
        float detail(String s);
        float chip(String s);
    }

    /** What the button shows: the detail ("5 min left · 2×", "2×", "") and the chip's name ("" for the icon alone). */
    static final class Fit {
        final String detail, chip;

        Fit(String detail, String chip) {
            this.detail = detail;
            this.chip = chip;
        }
    }

    /** "5 min left · 2×": the time and the speed there are. */
    static String detail(String time, String speed) {
        StringBuilder out = new StringBuilder();
        if (time != null && !time.isEmpty()) out.append(time);
        if (speed != null && !speed.isEmpty()) out.append(out.length() > 0 ? DOT : "").append(speed);
        return out.toString();
    }

    /** The fixed parts of the left part, and of the chip with a name ({@code named}) or without. */
    static float leftFixed(float dp) { return dp * (PAD_DP + GLYPH_DP + GLYPH_GAP_DP + END_PAD_DP); }

    static float chipFixed(float dp, boolean named) {
        float w = dp * (DIVIDER_DP + 2 * CHIP_PAD_DP + ICON_DP + CARET_DP + (named ? ICON_GAP_DP : 0));
        return Math.max(w, dp * CHIP_MIN_DP);
    }

    /**
     * What fits on one line in {@code pillWidth} (pixels at {@code dp} pixels a dp). Shrinks in this
     * order, never wrapping: "left" goes from the time ("5 min left" → "5 min"), then the time goes (the
     * speed stays), then the chip's name shortens ("This phone" → "Phone"), then the chip is its icon and
     * ▾ alone. Past that the action itself is cut short where it is drawn. {@code chip} null: no chip
     * (Open player).
     */
    static Fit fit(ItemPage.Words w, String[] chip, float pillWidth, float dp, Measure m) {
        String[] details = {
                detail(w.time, w.speed),
                detail(w.timeShort, w.speed),
                detail("", w.speed),
        };
        String[] names = chip == null ? new String[] { null } : chip;
        float head = m.head(w.head);
        // The detail shrinks first with the chip whole, then the chip with the detail at its least.
        for (int d = 0; d < details.length; d++) {
            if (fits(head, details[d], names[0], pillWidth, dp, m)) return new Fit(details[d], names[0]);
        }
        String least = details[details.length - 1];
        for (int c = 1; c < names.length; c++) {
            if (fits(head, least, names[c], pillWidth, dp, m)) return new Fit(least, names[c]);
        }
        return new Fit(least, names[names.length - 1]);
    }

    private static boolean fits(float head, String detail, String chip, float pillWidth, float dp, Measure m) {
        float used = leftFixed(dp) + head;
        if (!detail.isEmpty()) used += dp * DETAIL_GAP_DP + m.detail(detail);
        if (chip != null) used += chipFixed(dp, !chip.isEmpty()) + (chip.isEmpty() ? 0 : m.chip(chip));
        return used <= pillWidth;
    }
}
