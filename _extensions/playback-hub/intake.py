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
import re
import shlex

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
