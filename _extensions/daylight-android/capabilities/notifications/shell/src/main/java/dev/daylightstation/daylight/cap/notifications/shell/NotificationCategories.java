package dev.daylightstation.daylight.cap.notifications.shell;

/**
 * The words of the notification categories on This device: how loud a category is, the group it
 * reads under, and what it is for when the category itself carries no description. Pure.
 */
final class NotificationCategories {
    private NotificationCategories() { }

    /** "Connected to home": the push link's own notice (PushLinkService.CHANNEL). */
    static final String PUSH_LINK = "daylight_push_link_2";
    /** Downloads: the keep and undo notices, and the running download's own card. */
    static final String DOWNLOADS = "daylight_downloads";

    /**
     * Android's importance as what the person sees and hears (NotificationManager.IMPORTANCE_*).
     * Never "Silent": a low category still shows in the shade, and the word read as hidden.
     */
    static String level(int importance) {
        if (importance <= 0) return "Off";
        if (importance == 1) return "In the list only";
        if (importance == 2) return "Shown, no sound";
        if (importance == 3) return "Shown with sound";
        return "Pops up with sound";
    }

    /** When a running service's own notice shows; "" for a category the person switches. */
    static String shownWhile(String id) {
        if (id == null) return "";
        switch (id) {
            case "daylight_recording": return "Shown while recording";
            case "default_channel_id": return "Shown while playing";
            case "daylight_play_start": return "Shown while a play starts";
            case "daylight_service": return "Shown while running in the background";
            case "daylight_downloads_running": return "Shown while downloading";
            default: return "";
        }
    }

    /**
     * The one-line state of a category on This device. {@code androidOff}: Android blocks it (the
     * category, its group or the app's notifications); {@code personOn}: the app's own switch.
     */
    static String state(String id, int importance, boolean androidOff, boolean personOn) {
        if (androidOff || importance == 0) return "Off";
        String running = shownWhile(id);
        if (!running.isEmpty()) return running;
        if (!personOn) return "Off";
        if (PUSH_LINK.equals(id)) return "Shown while connected";
        return level(importance);
    }

    /** The household's pushes (push-<family>-<tier>) and its messages in the car; the rest are this phone's own. */
    static boolean household(String id) {
        return id != null && (id.startsWith("push-") || "daylight-car".equals(id));
    }

    /** A channel group's name as it reads before the category's own; "Daylight" (the app's own group) reads as none. */
    static String groupLabel(String groupName) {
        if (groupName == null || groupName.isEmpty() || "Daylight".equals(groupName)) return "";
        return groupName;
    }

    /** What a category is for: its own description, else the app's word for its id. */
    static String purpose(String id, String description) {
        if (description != null && !description.trim().isEmpty()) return description.trim();
        if (id == null) return "";
        switch (id) {
            case "daylight_general": return "Setup notices from the app itself";
            case "daylight_uploads": return "Voice memos and photos sending home";
            case "daylight_downloads": return "When media is kept on this device, or removed";
            case "daylight_downloads_running": return "Shown while media downloads to this device";
            case "daylight_play_start": return "Shown briefly while a play starts on a speaker or screen";
            case "daylight_recording": return "Shown while a voice memo records";
            case "default_channel_id": return "What is playing, with its controls";
            default:
                if (id.endsWith("-alert")) return "Household pushes that ask for attention";
                if (id.endsWith("-low")) return "Household pushes shown quietly";
                return "";
        }
    }
}
