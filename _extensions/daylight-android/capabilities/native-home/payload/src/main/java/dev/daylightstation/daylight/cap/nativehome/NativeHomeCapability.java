package dev.daylightstation.daylight.cap.nativehome;

import android.content.Context;

import dev.daylightstation.daylight.api.HomeHost;
import dev.daylightstation.daylight.core.Capability;
import dev.daylightstation.daylight.core.CoreContext;
import dev.daylightstation.daylight.core.MainThread;
import dev.daylightstation.daylight.core.Replies;
import dev.daylightstation.daylight.core.Router;
import dev.daylightstation.daylight.core.SettingsRegistry.Type;
import dev.daylightstation.daylight.core.spi.DeviceAdminAccess;
import dev.daylightstation.daylight.core.spi.OwnerPolicyControl;
import dev.daylightstation.daylight.core.spi.OwnerPolicyHolder;

import org.json.JSONObject;

/**
 * The native home's payload half: the screen the shell's HomeActivity shows, and making that
 * Activity the device's HOME. As device owner with no owner hold it enables the HOME alias
 * and sets it as the persistent preferred HOME, so Home and boot land here whatever other
 * launcher is installed. It never hides or disables another launcher or Settings.
 *
 * It is an {@link OwnerPolicyHolder}: POST /device-owner/release (and the shell's crash-loop
 * guard, which does the same from the shell) clears the preference and disables the alias,
 * which hands HOME back to the device's own launcher; /device-owner/resume claims it again.
 */
public final class NativeHomeCapability implements Capability {
    static final String CLAIM = "home.claim";
    static final String STATUS_LINE = "home.statusLine";

    private CoreContext core;
    private volatile HomePolicy policy;
    private volatile boolean running;
    /** What claiming HOME last met, or null. */
    private volatile String error;
    private volatile boolean claimed;
    private final HomeScreen screen = new HomeScreen(() -> (String) core.settings().get(STATUS_LINE));
    private volatile HomeHost host;

    void usePolicyForTest(HomePolicy p) { policy = p; }

    @Override public String name() { return "native-home"; }

    @Override public void register(CoreContext core) {
        this.core = core;
        core.settings().declare(CLAIM, Type.BOOLEAN, true);
        core.settings().declare(STATUS_LINE, Type.STRING, "");
        core.settings().onChange(key -> {
            if (STATUS_LINE.equals(key)) MainThread.post(screen::refresh);
            if (CLAIM.equals(key) && running) apply();
        });
        core.services().provide(OwnerPolicyHolder.class, holder);
        core.router().route("GET", "/home", req -> Router.Response.json(200, status()));
    }

    @Override public void start() {
        Object ctx = core.shell() == null ? null : core.shell().context();
        if (policy == null && ctx instanceof Context) policy = new AndroidHomePolicy((Context) ctx);
        running = true;
        // Hears the Activity that already exists (a payload swap leaves it up) and any later one.
        core.components().watch(HomeHost.COMPONENT, instance -> {
            if (!running) return;
            if (instance instanceof HomeHost) {
                host = (HomeHost) instance;
                host.attach(screen);
            } else {
                host = null;
            }
        });
        apply();
    }

    @Override public void stop() {
        running = false;
        HomeHost h = host;
        host = null;
        try { if (h != null) h.detach(screen); } catch (Throwable ignored) { }
    }

    private boolean owner() {
        DeviceAdminAccess a = core.services().find(DeviceAdminAccess.class);
        return a != null && a.isOwner();
    }

    private String hold() {
        OwnerPolicyControl c = core.services().find(OwnerPolicyControl.class);
        return c == null ? null : c.hold();
    }

    /** Claim HOME where this device is to have it: owner, no hold, and home.claim on. */
    synchronized void apply() {
        HomePolicy p = policy;
        if (p == null) return;
        if (!(Boolean) core.settings().get(CLAIM) || hold() != null || !owner()) {
            claimed = false;
            return;
        }
        String failed = p.setAlias(true);
        if (failed == null) failed = p.preferHome();
        boolean was = claimed;
        claimed = failed == null;
        if (!java.util.Objects.equals(failed, error) || was != claimed) {
            note(failed == null ? "HOME claimed: the native home is the persistent preferred HOME" : "HOME not claimed: " + failed);
        }
        error = failed;
    }

    private final OwnerPolicyHolder holder = new OwnerPolicyHolder() {
        @Override public String name() { return "native-home"; }

        @Override public String releaseOwnerPolicy() {
            HomePolicy p = policy;
            if (p == null) return null;
            synchronized (NativeHomeCapability.this) {
                String failed = p.clearPreferred();
                String alias = p.setAlias(false);
                claimed = false;
                String all = failed == null ? alias : alias == null ? failed : failed + "; " + alias;
                note("HOME released" + (all == null ? "" : ": " + all));
                return all;
            }
        }

        @Override public String resumeOwnerPolicy() {
            apply();
            return error;
        }
    };

    private void note(String message) { if (core.shell() != null) core.shell().note("HOME", message); }

    JSONObject status() throws Exception {
        HomePolicy p = policy;
        String h = hold();
        return Replies.ok()
                .put("attached", host != null)
                .put("claimed", claimed)
                .put("alias", p == null ? "unknown" : p.aliasState())
                .put("deviceOwner", owner())
                .put("ownerHold", h == null ? JSONObject.NULL : h)
                .put("error", error == null ? JSONObject.NULL : error);
    }
}
