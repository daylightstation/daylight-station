package net.kckern.daylight.cap.notifications;

import net.kckern.daylight.core.SpecialPermissions;
import net.kckern.daylight.core.spi.LocalNotices;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.function.Consumer;

/**
 * Runs each special permission this build declares (capability.yml `specialPermissions:`)
 * at payload start and every time the app comes to the front. A missing one is one notice,
 * "Allow <label>", with the capability's why, whose tap opens
 * daylight://settings/permission/<id> and so the grant screen; a granted one has its
 * notice removed. A line `permission.check <id> granted=<true|false>` is logged when an
 * answer changes, never on a run that changed nothing.
 */
final class PermissionDoctor {
    /** Whether a check passes now (shell-kit SpecialPermissionChecks on the phone). */
    interface Checks { boolean granted(String check); }

    static final String NOTICE_PREFIX = "perm-";
    static final String LINK_PREFIX = "daylight://settings/permission/";

    private final List<SpecialPermissions.Entry> entries;
    private final Checks checks;
    private final LocalNotices notices;
    private final Consumer<String> log;
    private final Map<String, Boolean> last = new LinkedHashMap<>();

    PermissionDoctor(List<SpecialPermissions.Entry> entries, Checks checks, LocalNotices notices, Consumer<String> log) {
        this.entries = entries;
        this.checks = checks;
        this.notices = notices;
        this.log = log;
    }

    static String noticeId(String id) { return NOTICE_PREFIX + id; }

    static String link(String id) { return LINK_PREFIX + id; }

    /** One pass over every declared check. Answers each id's state. */
    synchronized Map<String, Boolean> run() {
        for (SpecialPermissions.Entry e : entries) {
            boolean granted;
            try {
                granted = checks.granted(e.check);
            } catch (RuntimeException | LinkageError unknown) {
                // An installed shell older than the check, or an Android that will not say: not shown as missing.
                continue;
            }
            Boolean before = last.put(e.id, granted);
            if (before != null && before == granted) continue;
            log.accept("permission.check " + e.id + " granted=" + granted);
            try {
                if (granted) {
                    notices.cancel(noticeId(e.id));
                } else {
                    notices.post(noticeId(e.id), LocalNotices.GENERAL, "Allow " + e.label, e.why, link(e.id));
                }
            } catch (RuntimeException refused) {
                log.accept("permission notice " + e.id + " not shown: " + refused.getClass().getSimpleName());
            }
        }
        return states();
    }

    /** The last answer for each id; a check not run yet is absent. */
    synchronized Map<String, Boolean> states() {
        return new LinkedHashMap<>(last);
    }
}
