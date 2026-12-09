package dev.daylightstation.daylight.cap.deviceowner;

import android.content.Context;

import dev.daylightstation.daylight.api.DeviceOwner;
import dev.daylightstation.daylight.core.Capability;
import dev.daylightstation.daylight.core.CoreContext;
import dev.daylightstation.daylight.core.Replies;
import dev.daylightstation.daylight.core.Router;
import dev.daylightstation.daylight.core.UnsupportedException;
import dev.daylightstation.daylight.core.spi.DeviceAdminAccess;

import org.json.JSONObject;

/**
 * Device ownership with no kiosk attached: the admin and owner facts, lockNow and reboot,
 * for every capability that needs them (DeviceAdminAccess), and GET /device-owner.
 * Becoming owner is done on the device (`dpm set-device-owner`); giving it up is the shell
 * half's adb-only release receiver. Nothing here applies a policy: lock task, HOME and the
 * watcher are lockdown's.
 */
public final class DeviceOwnerCapability implements Capability {
    private CoreContext core;
    private volatile OwnerDevice device;
    /** Test seam: the JVM has no device-policy service. */
    void useDeviceForTest(OwnerDevice d) { device = d; }

    @Override public String name() { return "device-owner"; }

    /**
     * Made on first use rather than at start, so a capability that starts before this one
     * (capabilities start in the order the device file lists them) still reads true facts.
     * Null with no Android context (JVM tests).
     */
    private OwnerDevice device() {
        OwnerDevice d = device;
        if (d != null) return d;
        Object ctx = core == null || core.shell() == null ? null : core.shell().context();
        if (!(ctx instanceof Context)) return null;
        synchronized (this) {
            if (device == null) device = new AndroidOwnerDevice((Context) ctx);
            return device;
        }
    }

    private final DeviceAdminAccess admin = new DeviceAdminAccess() {
        @Override public boolean adminActive() { OwnerDevice d = device(); return d != null && d.adminActive(); }
        @Override public boolean isOwner() { OwnerDevice d = device(); return d != null && d.isOwner(); }
        @Override public boolean adminFeature() { OwnerDevice d = device(); return d != null && d.adminFeature(); }
        @Override public void lockNow() {
            OwnerDevice d = device();
            if (d == null || !d.adminActive()) throw new UnsupportedException("device admin required");
            d.lockNow();
        }
        @Override public void reboot() {
            OwnerDevice d = device();
            if (d == null || !d.isOwner()) throw new UnsupportedException("device owner required");
            d.reboot();
        }
    };

    @Override public void register(CoreContext core) {
        this.core = core;
        core.services().provide(DeviceAdminAccess.class, admin);
        core.router().route("GET", "/device-owner", req -> Router.Response.json(200, status()));
    }

    @Override public void start() { }

    @Override public void stop() { }

    private String ownPackage() {
        Object ctx = core.shell() == null ? null : core.shell().context();
        return ctx instanceof Context ? ((Context) ctx).getPackageName() : "<package>";
    }

    /** GET /device-owner. The release command is what to run from adb; it is not an API. */
    JSONObject status() throws Exception {
        String pkg = ownPackage();
        return Replies.ok()
                .put("adminFeature", admin.adminFeature())
                .put("adminActive", admin.adminActive())
                .put("deviceOwner", admin.isOwner())
                .put("adminComponent", pkg + "/" + DeviceOwner.ADMIN_RECEIVER)
                .put("setCommand", "adb shell dpm set-device-owner " + pkg + "/" + DeviceOwner.ADMIN_RECEIVER)
                .put("releaseCommand", "adb shell am broadcast -a " + DeviceOwner.RELEASE_ACTION + " -n " + pkg + "/" + DeviceOwner.RELEASE_RECEIVER);
    }
}
