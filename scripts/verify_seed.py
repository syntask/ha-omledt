#!/usr/bin/env python3
"""Verify seeded entities exist in the dev HA instance."""

import json
import os
import urllib.request

ENV_FILE = os.path.join(os.path.dirname(__file__), "..", "dev", "config", ".env.test")


def load_env():
    env = {}
    if os.path.exists(ENV_FILE):
        with open(ENV_FILE) as f:
            for line in f:
                line = line.strip()
                if "=" in line:
                    k, v = line.split("=", 1)
                    env[k] = v
    env.setdefault("HA_URL", "http://localhost:8123")
    return env


EXPECTED = [
    "light.bed_light",
    "light.kitchen_lights",
    "light.office_rgbw_lights",
    "light.living_room_rgbww_lights",
    "light.entrance_color_white_lights",
    "light.omledt_group",
    "light.omledt_rgb_group",
    "light.omledt_dimmer_only",
    "light.omledt_on_off_only",
    "fan.living_room_fan",
    "fan.percentage_full_fan",
    "cover.living_room_window",
    "cover.garage_door",
    "lock.front_door",
    "alarm_control_panel.alarmo",  # may differ
]


def main():
    env = load_env()
    base = env["HA_URL"]
    token = env.get("HA_TOKEN")
    headers = {}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    req = urllib.request.Request(base + "/api/states", headers=headers)
    with urllib.request.urlopen(req, timeout=15) as resp:
        states = json.loads(resp.read())
    ids = {s["entity_id"] for s in states}
    print(f"{'entity_id':45} {'status':10}")
    print("-" * 60)
    missing = []
    for eid in EXPECTED:
        status = "OK" if eid in ids else "MISSING"
        if eid not in ids:
            missing.append(eid)
        print(f"{eid:45} {status}")
    # show actual lights/fans/covers/locks/alarms
    print("\nActual relevant entities:")
    for s in states:
        if s["entity_id"].split(".")[0] in (
            "light",
            "fan",
            "cover",
            "lock",
            "alarm_control_panel",
            "valve",
        ):
            print(" ", s["entity_id"])
    if missing:
        print("\nSome expected entities missing (demo IDs may differ). Update EXPECTED if needed.")
    else:
        print("\nAll expected entities present.")


if __name__ == "__main__":
    main()
