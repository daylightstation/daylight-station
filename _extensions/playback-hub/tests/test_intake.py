#!/usr/bin/env python3
"""intake.py pure helpers: config, D-Bus paths, AVRCP parsing, commands.

Run: python3 tests/test_intake.py
"""
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
import intake  # noqa: E402

FAILS = []
def check(cond, msg):
    print(("ok   " if cond else "FAIL ") + msg)
    if not cond:
        FAILS.append(msg)

# --- config ---
doc = {"intake": [
    {"id": "kc-s24", "name": "KC's S24", "mac": "dc:69:e2:e5:ab:e8", "controller": "hci8"},
    {"id": "bad id!", "mac": "x"},
]}
entries = intake.read_entries(doc)
check(len(entries) == 1, "invalid entries are dropped")
e = entries[0]
check(e["mac"] == "DC:69:E2:E5:AB:E8", "mac upper-cased")
check(e["sink"] == "daylight-intake.kc-s24", "sink name derived from id")
check(e["device_path"] == "/org/bluez/hci8/dev_DC_69_E2_E5_AB_E8", "device path")
check(intake.read_entries({}) == [], "no intake section -> empty")
check(intake.find_entry(entries, "kc-s24") is e, "find by id")
check(intake.find_entry(entries, "nope") is None, "unknown id -> None")

# --- AVRCP parsing (busctl get-property output) ---
out = ('s "playing"\n'
       'u 607585\n'
       'a{sv} 7 "Title" s "Endurance" "TrackNumber" u 1 "NumberOfTracks" u 1 '
       '"Duration" u 37267805 "Album" s "Endurance" "Artist" s "Alfred Lansing" "Genre" s ""\n')
st = intake.parse_player(out)
check(st["status"] == "playing", "status")
check(st["position_ms"] == 607585, "position")
check(st["track"] == {"title": "Endurance", "artist": "Alfred Lansing",
                       "album": "Endurance", "duration_ms": 37267805}, "track")
check(intake.parse_player("") is None, "empty output -> None")
check(intake.parse_player('s "paused"\nu 5\na{sv} 0\n')["track"]["title"] is None, "no track fields")

# --- commands ---
check(intake.player_method("play") == "Play", "play")
check(intake.player_method("previous") == "Previous", "previous")
check(intake.player_method("rm -rf") is None, "unknown command refused")

print("\n%d failure(s)" % len(FAILS))
sys.exit(1 if FAILS else 0)
