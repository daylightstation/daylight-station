"""Push for audio intake: BlueZ PropertiesChanged signals -> per-source events.

The watcher listens on the system bus for property changes under each intake
entry's device path (player, transport, device, control), and the Broadcaster
fans the source id out to every subscriber (web.py's SSE clients) after a
short debounce, so one play/pause burst (Position, Status, Position within
~50 ms) becomes one event.

Pure helpers need no D-Bus; dbus/gi are imported only by start_dbus_watcher.
"""
import queue
import threading
import time

RELEVANT = {
    "org.bluez.MediaPlayer1": {"Status", "Track", "Position"},
    "org.bluez.MediaTransport1": {"State"},
    "org.bluez.Device1": {"Connected"},
    "org.bluez.MediaControl1": {"Player", "Connected"},
}


def source_for_path(entries, path):
    """The id of the entry whose device_path is `path` or an ancestor of it."""
    if not path:
        return None
    path = str(path)
    for e in entries or []:
        dev = e.get("device_path")
        if dev and (path == dev or path.startswith(dev + "/")):
            return e["id"]
    return None


def relevant(interface, changed_keys):
    """True when a change to these properties can change the state view."""
    wanted = RELEVANT.get(str(interface))
    return bool(wanted) and any(str(k) in wanted for k in changed_keys or ())


class Broadcaster:
    """Thread-safe fan-out of source ids to subscriber queues.

    notify() opens a debounce window per source (the first notify starts a
    timer; later ones inside the window are absorbed) and the id is emitted
    once when the window closes. A fixed window rather than a trailing one:
    latency is bounded at debounce_s even if signals keep coming. Subscribers
    read the current state when they handle the event, so the changes that
    arrived during the window are included.

    Queues are bounded; a full queue drops its oldest id so a slow client
    never blocks the D-Bus thread."""

    def __init__(self, debounce_s=0.15, maxsize=64, timer=threading.Timer):
        self.debounce_s = debounce_s
        self.maxsize = maxsize
        self._timer = timer
        self._lock = threading.Lock()
        self._subs = []
        self._pending = {}  # source id -> open timer

    def subscribe(self):
        q = queue.Queue(maxsize=self.maxsize)
        with self._lock:
            self._subs.append(q)
        return q

    def unsubscribe(self, q):
        with self._lock:
            if q in self._subs:
                self._subs.remove(q)

    def subscriber_count(self):
        with self._lock:
            return len(self._subs)

    def notify(self, source_id):
        with self._lock:
            if source_id in self._pending:
                return
            t = self._timer(self.debounce_s, self._emit, (source_id,))
            t.daemon = True
            self._pending[source_id] = t
        t.start()

    def _emit(self, source_id):
        with self._lock:
            self._pending.pop(source_id, None)
            subs = list(self._subs)
        for q in subs:
            _put_drop_oldest(q, source_id)


def _put_drop_oldest(q, item):
    for _ in range(3):  # a consumer can race us; give up rather than spin
        try:
            q.put_nowait(item)
            return
        except queue.Full:
            try:
                q.get_nowait()
            except queue.Empty:
                pass


def _import_dbus():
    import dbus
    from dbus.mainloop.glib import DBusGMainLoop
    from gi.repository import GLib
    return dbus, DBusGMainLoop, GLib


def start_dbus_watcher(get_entries, broadcaster, log=print, importer=_import_dbus,
                       thread_factory=threading.Thread, sleep=time.sleep, max_restarts=1000):
    """Watch BlueZ PropertiesChanged on the system bus in a daemon thread.

    Returns the thread, or None when dbus/gi or the system bus is unavailable
    (logged once; the hub works without push and the backend keeps polling).
    A main loop that dies is logged and restarted after 5 s, at most
    `max_restarts` times."""
    try:
        dbus, DBusGMainLoop, GLib = importer()
        DBusGMainLoop(set_as_default=True)
        bus = dbus.SystemBus()
    except Exception as err:
        log("intake.events.unavailable %s" % err)
        return None

    def on_changed(interface, changed, invalidated, path=None):
        try:
            keys = list(changed or {}) + list(invalidated or [])
            if not relevant(interface, keys):
                return
            sid = source_for_path(get_entries(), path)
            if sid:
                broadcaster.notify(sid)
        except Exception as err:
            log("intake.events.handler.failed %s" % err)

    bus.add_signal_receiver(on_changed, signal_name="PropertiesChanged",
                            dbus_interface="org.freedesktop.DBus.Properties",
                            bus_name="org.bluez", path_keyword="path")

    def run():
        for _ in range(max_restarts):
            try:
                GLib.MainLoop().run()
                log("intake.events.loop.exited")
            except Exception as err:
                log("intake.events.loop.failed %s" % err)
            sleep(5)
        log("intake.events.loop.gave_up")

    t = thread_factory(target=run, name="intake-events", daemon=True)
    t.start()
    return t
