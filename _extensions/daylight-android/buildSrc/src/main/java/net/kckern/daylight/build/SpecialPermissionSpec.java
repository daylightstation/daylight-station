package net.kckern.daylight.build;

import java.util.Arrays;
import java.util.Collections;
import java.util.LinkedHashSet;
import java.util.Set;
import java.util.regex.Pattern;

/**
 * One grant a capability needs that a person gives in Settings, from its capability.yml:
 *
 *   specialPermissions:
 *     - id: full-screen                                        # [a-z-]{1,32}, unique per device
 *       permission: android.permission.USE_FULL_SCREEN_INTENT  # optional; joins the manifest set
 *       check: fullScreenIntent                                # one of CHECKS
 *       label: "Full-screen alerts"
 *       why: "Show approval requests and alarms over the lock screen, like an incoming call."
 *
 * The device's list is generated into DeviceConfig.SPECIAL_PERMISSIONS, and the
 * notifications capability's PermissionDoctor checks each one at run time.
 */
public final class SpecialPermissionSpec {
    /**
     * The checks shell-kit's SpecialPermissionChecks knows. The same list is in
     * SpecialPermissionChecks.CHECKS; a check here that is not there would never be granted.
     */
    public static final Set<String> CHECKS = Collections.unmodifiableSet(new LinkedHashSet<>(Arrays.asList(
            "postNotifications", "fullScreenIntent", "batteryUnrestricted", "nfcOn", "biometricEnrolled",
            "fineLocation", "backgroundLocation", "activityRecognition", "locationOn")));
    static final Pattern ID = Pattern.compile("[a-z-]{1,32}");
    static final int MAX_LABEL = 40;
    static final int MAX_WHY = 200;
    static final Set<String> KEYS = Collections.unmodifiableSet(new LinkedHashSet<>(Arrays.asList(
            "id", "permission", "check", "label", "why")));

    public final String id;
    /** A manifest permission name, or null. */
    public final String permission;
    public final String check;
    public final String label;
    public final String why;
    /** The capability that declared it. */
    public final String capability;

    SpecialPermissionSpec(String id, String permission, String check, String label, String why, String capability) {
        this.id = id;
        this.permission = permission;
        this.check = check;
        this.label = label;
        this.why = why;
        this.capability = capability;
    }
}
