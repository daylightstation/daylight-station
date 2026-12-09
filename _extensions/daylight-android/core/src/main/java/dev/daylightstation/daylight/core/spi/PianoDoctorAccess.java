package dev.daylightstation.daylight.core.spi;

import org.json.JSONObject;

/**
 * The piano doctor, as the kiosk page reaches it: the latest check, and requests to
 * check or fix now. Checks and fixes run on the doctor's own thread; these calls never
 * wait for one.
 */
public interface PianoDoctorAccess {
    /** The latest check, the open incident and the fix in progress, for the page. */
    JSONObject summary();

    /** Start a check now. False when one is already running. */
    boolean requestCheck(String source);

    /** Start the fix for the current verdict. False when a fix is already running. */
    boolean requestFix(String source);

    /** A maintenance-panel event: opened, closed or action. Logged with the open incident. */
    void maintenance(String event, JSONObject detail);
}
