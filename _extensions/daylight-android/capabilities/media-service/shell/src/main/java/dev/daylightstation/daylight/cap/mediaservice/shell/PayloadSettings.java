package dev.daylightstation.daylight.cap.mediaservice.shell;

/**
 * Home's playback settings layer as the speed policy asks it ({@link ContextSpeed.SettingsSource}):
 * through the payload's media port, which holds the backend client. Blocking; call it off the
 * main thread. Anything but an answer (no payload yet, a home without the route, no network) is
 * "no answer", never an exception.
 */
final class PayloadSettings implements ContextSpeed.SettingsSource {
    static final long WAIT_MS = 6000;

    private final PayloadMedia media;

    PayloadSettings(PayloadMedia media) { this.media = media; }

    @Override public ContextSpeed.Answer resolve(ContextSpeed.Item item) {
        if (item.contentId.isEmpty()) return null;
        try { return ContextSpeed.Answer.parse(media.playbackSettings(item.contentId, item.listId, WAIT_MS)); }
        catch (Exception noAnswer) { return null; }
    }

    @Override public ContextSpeed.Saved choose(ContextSpeed.Item item, String scope, float rate) {
        if (item.contentId.isEmpty()) return ContextSpeed.Saved.NO_ANSWER;
        try { return ContextSpeed.Saved.parse(media.playbackChoice(item.contentId, item.listId, scope, rate, WAIT_MS)); }
        catch (Exception noAnswer) { return ContextSpeed.Saved.NO_ANSWER; }
    }
}
