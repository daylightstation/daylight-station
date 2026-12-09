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

# --- runtime with a fake runner ---
calls = []
def fake(responses):
    def run(argv, timeout=5):
        calls.append(list(argv))
        for key, val in responses.items():
            if key in " ".join(argv):
                return val
        return (0, "")
    return run

calls.clear()
run = fake({"MediaPlayer1 Status": (0, out)})
check(intake.read_state(e, run=run)["track"]["title"] == "Endurance", "read_state parses busctl")
check(calls[0][:3] == ["busctl", "get-property", "org.bluez"], "read_state uses busctl")
check(calls[0][3] == e["device_path"] + "/player0", "player path")

calls.clear()
run = fake({"MediaPlayer1 Status": (1, "")})
check(intake.read_state(e, run=run) is None, "no player -> None")

calls.clear()
check(intake.send_command(e, "pause", run=fake({})) is True, "send ok")
check(calls[0][-1] == "Pause" and calls[0][1] == "call", "busctl call Pause")
check(intake.send_command(e, "bogus", run=fake({})) is False, "bogus refused without a call")

calls.clear()
intake.ensure_trusted(e, run=fake({"Trusted": (0, "b false\n")}))
check(any(c[1] == "set-property" and c[-1] == "true" for c in calls), "sets Trusted when false")
calls.clear()
intake.ensure_trusted(e, run=fake({"Trusted": (0, "b true\n")}))
check(not any(c[1] == "set-property" for c in calls), "no write when already trusted")

calls.clear()
links = ("bluez_input.DC_69_E2_E5_AB_E8.2:output_FL\n"
         "bluez_input.DC_69_E2_E5_AB_E8.2:output_FR\n")
linked = intake.link_once(e, run=fake({"pw-link -o": (0, links), "pw-link -l": (0, "")}))
check(linked == "bluez_input.DC_69_E2_E5_AB_E8.2", "link_once finds the phone node")
check(["pw-link", "bluez_input.DC_69_E2_E5_AB_E8.2:output_FL", "daylight-intake.kc-s24:playback_FL"] in calls, "links FL")
calls.clear()
already = "bluez_input.DC_69_E2_E5_AB_E8.2:output_FL\n  |-> daylight-intake.kc-s24:playback_FL\n"
check(intake.link_once(e, run=fake({"pw-link -o": (0, links), "pw-link -l": (0, already)})) is None, "already linked -> no-op")

argv = intake.stream_argv(e)
check(argv[0] == "sh" and "pw-record" in argv[2] and "daylight-intake.kc-s24" in argv[2], "stream reads the sink")
check("-f mp3" in argv[2] and "pipe:1" in argv[2], "stream encodes mp3 to stdout")

# --- ensure_sink: one loopback per phone, spawned only when missing ---
spawned = []
def fake_spawn(argv, **kw):
    spawned.append(list(argv))
check(intake.ensure_sink(e, run=fake({"pw-link -i": (0, "alsa_output.x:playback_FL\n")}),
                         spawn=fake_spawn) is True, "missing sink -> spawned")
check(len(spawned) == 1 and spawned[0][0] == "pw-loopback"
      and any("node.name=daylight-intake.kc-s24" in a for a in spawned[0]), "spawns one pw-loopback for the sink")
spawned.clear()
present = "daylight-intake.kc-s24:playback_FL\ndaylight-intake.kc-s24:playback_FR\n"
check(intake.ensure_sink(e, run=fake({"pw-link -i": (0, present)}), spawn=fake_spawn) is False,
      "sink present -> False")
check(spawned == [], "sink present -> nothing spawned")

print("\n%d failure(s)" % len(FAILS))
sys.exit(1 if FAILS else 0)
