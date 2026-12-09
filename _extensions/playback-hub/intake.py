"""Bluetooth audio intake: a phone streams to the hub as to a speaker.

Pure helpers (config, D-Bus paths, AVRCP parsing, command map) and the
side-effecting runtime (trust, sink, link, state, command, stream) used by
web.py and the `intake.py run` loop. Config: the `intake:` list in
devices.yml, one entry per phone:

    intake:
      - id: kc-s24          # [a-z0-9-]+, used in URLs and sink names
        name: KC's S24
        mac: DC:69:E2:E5:AB:E8
        controller: hci8    # a controller no headset slot uses
"""
import os
import re
import shlex
import subprocess

ID_RE = re.compile(r"^[a-z0-9][a-z0-9-]{0,40}$")
MAC_RE = re.compile(r"^([0-9A-F]{2}:){5}[0-9A-F]{2}$")
CTRL_RE = re.compile(r"^hci[0-9]{1,2}$")

PLAYER_METHODS = {
    "play": "Play", "pause": "Pause", "stop": "Stop",
    "next": "Next", "previous": "Previous",
}


def read_entries(doc):
    """Valid intake entries from a devices.yml document, normalized."""
    out = []
    for raw in (doc or {}).get("intake") or []:
        if not isinstance(raw, dict):
            continue
        iid = str(raw.get("id") or "")
        mac = str(raw.get("mac") or "").upper()
        ctrl = str(raw.get("controller") or "")
        if not (ID_RE.match(iid) and MAC_RE.match(mac) and CTRL_RE.match(ctrl)):
            continue
        out.append({
            "id": iid,
            "name": str(raw.get("name") or iid),
            "mac": mac,
            "controller": ctrl,
            "sink": "daylight-intake." + iid,
            "device_path": "/org/bluez/%s/dev_%s" % (ctrl, mac.replace(":", "_")),
        })
    return out


def find_entry(entries, iid):
    return next((e for e in entries if e["id"] == iid), None)


def player_method(command):
    return PLAYER_METHODS.get(command)


_STR = re.compile(r'"((?:[^"\\]|\\.)*)"\s+s\s+"((?:[^"\\]|\\.)*)"')
_UINT = re.compile(r'"([A-Za-z]+)"\s+u\s+([0-9]+)')


def parse_player(text):
    """Parse `busctl get-property ... MediaPlayer1 Status Position Track`."""
    lines = [l.strip() for l in (text or "").splitlines() if l.strip()]
    if len(lines) < 3 or not lines[0].startswith("s ") or not lines[1].startswith("u "):
        return None
    status = lines[0][2:].strip().strip('"')
    try:
        position = int(lines[1][2:].strip())
    except ValueError:
        return None
    strs = dict(_STR.findall(lines[2]))
    uints = {k: int(v) for k, v in _UINT.findall(lines[2])}
    return {
        "status": status,
        "position_ms": position,
        "track": {
            "title": strs.get("Title") or None,
            "artist": strs.get("Artist") or None,
            "album": strs.get("Album") or None,
            "duration_ms": uints.get("Duration"),
        },
    }


PW_ENV = {"XDG_RUNTIME_DIR": os.environ.get("XDG_RUNTIME_DIR") or "/run/user/1000"}


def _run(argv, timeout=5):
    try:
        p = subprocess.run(argv, capture_output=True, text=True, timeout=timeout,
                           env={**os.environ, **PW_ENV})
        return (p.returncode, p.stdout)
    except (OSError, subprocess.TimeoutExpired):
        return (1, "")


def read_state(entry, run=_run):
    rc, out = run(["busctl", "get-property", "org.bluez", entry["device_path"] + "/player0",
                   "org.bluez.MediaPlayer1", "Status", "Position", "Track"])
    return parse_player(out) if rc == 0 else None


def is_connected(entry, run=_run):
    rc, out = run(["busctl", "get-property", "org.bluez", entry["device_path"],
                   "org.bluez.Device1", "Connected"])
    return rc == 0 and out.strip() == "b true"


def send_command(entry, command, run=_run):
    method = player_method(command)
    if not method:
        return False
    rc, _ = run(["busctl", "call", "org.bluez", entry["device_path"] + "/player0",
                 "org.bluez.MediaPlayer1", method])
    return rc == 0


def ensure_trusted(entry, run=_run):
    """An untrusted phone's A2DP channel is rejected when no agent is up."""
    rc, out = run(["busctl", "get-property", "org.bluez", entry["device_path"],
                   "org.bluez.Device1", "Trusted"])
    if rc == 0 and out.strip() == "b false":
        run(["busctl", "set-property", "org.bluez", entry["device_path"],
             "org.bluez.Device1", "Trusted", "b", "true"])


def ensure_sink(entry, run=_run, spawn=subprocess.Popen):
    """A loopback sink per phone, never the default; its output goes nowhere."""
    rc, out = run(["pw-link", "-i"])
    if rc == 0 and (entry["sink"] + ":playback_FL") in out:
        return False
    spawn(["pw-loopback", "-m", "[FL FR]",
           "--capture-props=media.class=Audio/Sink node.name=%s node.description=Daylight-Intake-%s audio.position=[FL,FR]"
           % (entry["sink"], entry["id"]),
           "--playback-props=node.name=%s-out node.autoconnect=false node.passive=true" % entry["sink"]],
          env={**os.environ, **PW_ENV}, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    return True


def link_once(entry, run=_run):
    """Link the phone's stream node into its sink. The node exists only while
    the phone streams and stays suspended (the phone gives up) until linked."""
    node_prefix = "bluez_input." + entry["mac"].replace(":", "_") + "."
    rc, outs = run(["pw-link", "-o"])
    if rc != 0:
        return None
    node = next((l.split(":")[0] for l in outs.splitlines() if l.startswith(node_prefix)), None)
    if not node:
        return None
    _, links = run(["pw-link", "-l"])
    if _is_linked(links, node, entry["sink"]):
        return None
    for ch in ("FL", "FR"):
        run(["pw-link", "%s:output_%s" % (node, ch), "%s:playback_%s" % (entry["sink"], ch)])
    return node


def _is_linked(listing, node, sink):
    lines = listing.splitlines()
    for i, line in enumerate(lines):
        if line.strip() == node + ":output_FL":
            j = i + 1
            while j < len(lines) and lines[j].startswith(" "):
                if (sink + ":playback_FL") in lines[j]:
                    return True
                j += 1
    return False


def stream_argv(entry, bitrate_k=128):
    """Live MP3 of the phone's sink on stdout. Low latency: no read-ahead."""
    sink = shlex.quote(entry["sink"])
    return ["sh", "-c",
            "pw-record --target %s -P '{ stream.capture.sink=true node.name=%s-tap }' "
            "--format s16 --rate 48000 --channels 2 - "
            "| ffmpeg -hide_banner -loglevel error -fflags nobuffer -f s16le -ar 48000 -ac 2 -i - "
            "-c:a libmp3lame -b:a %dk -flush_packets 1 -f mp3 pipe:1" % (sink, sink, bitrate_k)]
