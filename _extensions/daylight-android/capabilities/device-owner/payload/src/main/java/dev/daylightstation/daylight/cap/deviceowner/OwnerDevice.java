package dev.daylightstation.daylight.cap.deviceowner;

/**
 * The device-policy calls this capability makes, behind an interface for JVM tests. The
 * real one is {@link AndroidOwnerDevice}. Reads answer false where they cannot be made.
 */
interface OwnerDevice {
    boolean adminActive();
    boolean isOwner();
    /** False on a device that can never have a device admin or a device owner (the Shield). */
    boolean adminFeature();
    void lockNow();
    void reboot();
}
