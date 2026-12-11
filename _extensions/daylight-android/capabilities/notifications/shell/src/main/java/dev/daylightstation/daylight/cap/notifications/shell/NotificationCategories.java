package dev.daylightstation.daylight.cap.notifications.shell;

/**
 * The words of the notification categories on This device: how loud a category is, the group it
 * reads under, and what it is for when the category itself carries no description. Pure.
 */
final class NotificationCategories {
    private NotificationCategories() { }

    /** Android's importance as a person says it (NotificationManager.IMPORTANCE_*). */
    static String level(int importance) {
        if (importance <= 0) return "Off";
        if (importance <= 2) return "Silent";
        if (importance == 3) return "Sound";
        return "Urgent";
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
