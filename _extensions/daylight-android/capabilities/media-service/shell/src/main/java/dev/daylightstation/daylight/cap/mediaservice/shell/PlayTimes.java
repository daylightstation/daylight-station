package dev.daylightstation.daylight.cap.mediaservice.shell;

/**
 * The two times under Now playing's seek bar, honest about speed (the approved frame, 2026-12-10):
 * "22:41 elapsed" on the left, in media time, as the axis is; "0:55 left at 2×" on the right, the media
 * time left divided by the rate the target actually plays at. A target that has not said its rate gets
 * no estimate: the right side says {@link #UNCONFIRMED}. Pure.
 */
final class PlayTimes {
    static final String UNCONFIRMED = "Playback speed unconfirmed";

    /** "22:41". */
    final String elapsed;
    /** "0:55", or "" when the length or the rate is not known. */
    final String left;
    /** "2×", or "" when the rate is not known. */
    final String rate;
    private final boolean lengthKnown;

    private PlayTimes(String elapsed, String left, String rate, boolean lengthKnown) {
        this.elapsed = elapsed;
        this.left = left;
        this.rate = rate;
        this.lengthKnown = lengthKnown;
    }

    /** @param rate the rate the target reports; 0 or less when it has not said */
    static PlayTimes of(long positionMs, long durationMs, float rate) {
        boolean length = durationMs > 0, known = rate > 0;
        String left = length && known ? NowPlayingActivity.clock(LongForm.remainingAtSpeed(positionMs, durationMs, rate)) : "";
        return new PlayTimes(NowPlayingActivity.clock(positionMs), left, known ? LongForm.speedLabel(rate) : "", length);
    }

    /** The small muted words after the time left: "left at 2×"; the unconfirmed line; "" with no length. */
    String leftUnit() {
        if (!lengthKnown) return "";
        return rate.isEmpty() ? UNCONFIRMED : "left at " + rate;
    }

    /** What TalkBack reads for the pair. */
    String spoken() {
        String unit = leftUnit();
        if (unit.isEmpty()) return elapsed + " elapsed";
        return elapsed + " elapsed, " + (left.isEmpty() ? unit : left + " " + unit);
    }
}
