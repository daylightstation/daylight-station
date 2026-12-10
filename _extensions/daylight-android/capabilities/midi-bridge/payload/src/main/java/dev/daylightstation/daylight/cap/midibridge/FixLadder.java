package dev.daylightstation.daylight.cap.midibridge;

import java.util.Arrays;
import java.util.List;

/**
 * The Bluetooth fix ladder: each rung is stronger than the one before, and each is
 * judged by the piano's echo. It stops at the first rung after which the echo comes
 * back. The re-pair (L3) runs only after L1 and L2 have failed in the same run, or
 * when a person asks for it by name.
 */
final class FixLadder {
    /** L1 app reconnect, L2 radio bounce, L3 forget and pair again. */
    static final List<String> RUNGS = Arrays.asList("L1", "L2", "L3");

    interface Rungs {
        /** Apply one rung. A throw is a failed rung; the ladder goes on to the next. */
        void apply(String rung) throws Exception;
        /** After a rung: is delivery back? */
        boolean verify();
        /** The link is stopping: take no further rung. */
        boolean stopped();
    }

    interface Listener {
        void attempt(String rung);
        void result(String rung, boolean fixed, long ms, String error);
    }

    static final class Result {
        final boolean fixed;
        /** The rung after which delivery came back, or null. */
        final String rung;
        final int attempts;

        Result(boolean fixed, String rung, int attempts) {
            this.fixed = fixed;
            this.rung = rung;
            this.attempts = attempts;
        }
    }

    private FixLadder() { }

    /** @param from the first rung, null for L1. An unknown rung is refused. */
    static Result run(String from, Rungs rungs, Listener listener, java.util.function.LongSupplier clock) {
        return run(from, null, rungs, listener, clock);
    }

    /** @param last the last rung to try, null for L3. */
    static Result run(String from, String last, Rungs rungs, Listener listener, java.util.function.LongSupplier clock) {
        int start = from == null ? 0 : RUNGS.indexOf(from);
        if (start < 0) throw new IllegalArgumentException("from must be L1, L2 or L3");
        int end = last == null ? RUNGS.size() - 1 : RUNGS.indexOf(last);
        if (end < 0) throw new IllegalArgumentException("last must be L1, L2 or L3");
        int attempts = 0;
        for (int i = start; i <= Math.max(end, start); i++) {
            if (rungs.stopped()) break;
            String rung = RUNGS.get(i);
            listener.attempt(rung);
            attempts++;
            long t0 = clock.getAsLong();
            String error = null;
            try { rungs.apply(rung); }
            catch (Exception e) { error = e.getMessage() == null ? e.getClass().getSimpleName() : e.getMessage(); }
            boolean fixed = !rungs.stopped() && rungs.verify();
            listener.result(rung, fixed, clock.getAsLong() - t0, error);
            if (fixed) return new Result(true, rung, attempts);
        }
        return new Result(false, null, attempts);
    }
}
