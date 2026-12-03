#!/usr/bin/env python3
"""Set up the dev Home Assistant instance: onboard admin, mint token, verify seed."""

import json
import os
import sys
import time
import urllib.error
import urllib.request

BASE = os.environ.get("HA_URL", "http://localhost:8123")
ENV_FILE = os.path.join(os.path.dirname(__file__), "..", "dev", "config", ".env.test")

ADMIN_USER = "admin"
ADMIN_PASSWORD = "admin"
ADMIN_NAME = "Admin"


def http(method, path, data=None, headers=None, timeout=10):
    url = BASE + path
    body = None
    h = dict(headers or {})
    if data is not None:
        body = json.dumps(data).encode()
        h.setdefault("Content-Type", "application/json")
    req = urllib.request.Request(url, data=body, headers=h, method=method)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            raw = resp.read()
            try:
                return resp.status, json.loads(raw) if raw else None
            except Exception:  # noqa: BLE001
                return resp.status, raw.decode(errors="replace")
    except urllib.error.HTTPError as e:
        raw = e.read()
        try:
            return e.code, json.loads(raw) if raw else None
        except Exception:  # noqa: BLE001
            return e.code, raw.decode(errors="replace")


def wait_for_ha():
    print("Waiting for Home Assistant...")
    for _ in range(60):
        try:
            status, _ = http("GET", "/api/onboarding")
            if status in (200, 401, 403):
                print("HA is up")
                return
        except Exception:  # noqa: BLE001, S110
            pass
        time.sleep(2)
    print("HA did not respond")
    sys.exit(1)


def onboard():
    status, data = http("GET", "/api/onboarding")
    print("onboarding:", status, data)
    steps = []
    if isinstance(data, list):
        steps = [d.get("step") if isinstance(d, dict) else d for d in data]
    if "user" in steps:
        print("Creating admin user...")
        status, data = http(
            "POST",
            "/api/onboarding/users",
            {
                "client_id": BASE + "/",
                "name": ADMIN_NAME,
                "username": ADMIN_USER,
                "password": ADMIN_PASSWORD,
                "language": "en",
            },
        )
        print("user creation:", status, data)
        return data.get("auth_code") if isinstance(data, dict) else None
    return None


def get_access_token(auth_code=None):
    if os.path.exists(ENV_FILE):
        try:
            with open(ENV_FILE) as f:
                for line in f:
                    if line.startswith("HA_TOKEN="):
                        return line.strip().split("=", 1)[1]
        except Exception:  # noqa: BLE001, S110
            pass
    # Try password grant
    data = {
        "grant_type": "password",
        "username": ADMIN_USER,
        "password": ADMIN_PASSWORD,
        "client_id": BASE + "/",
    }
    # form-encoded
    import urllib.parse

    body = urllib.parse.urlencode(data).encode()
    req = urllib.request.Request(
        BASE + "/auth/token",
        data=body,
        method="POST",
        headers={"Content-Type": "application/x-www-form-urlencoded"},
    )
    try:
        with urllib.request.urlopen(req, timeout=10) as resp:
            raw = resp.read()
            j = json.loads(raw)
            return j.get("access_token")
    except Exception as e:  # noqa: BLE001
        print("token error:", e)
    if auth_code:
        # exchange auth code
        data = {
            "grant_type": "authorization_code",
            "code": auth_code,
            "client_id": BASE + "/",
        }
        body = urllib.parse.urlencode(data).encode()
        req = urllib.request.Request(
            BASE + "/auth/token",
            data=body,
            method="POST",
            headers={"Content-Type": "application/x-www-form-urlencoded"},
        )
        try:
            with urllib.request.urlopen(req, timeout=10) as resp:
                raw = resp.read()
                j = json.loads(raw)
                return j.get("access_token")
        except Exception as e:  # noqa: BLE001
            print("auth_code exchange error:", e)
    return None


def create_long_lived_token(access_token):
    try:
        pass  # type: ignore
    except Exception:  # noqa: BLE001, S110
        pass
    # Use websocket-client if available
    try:
        import websocket as ws_mod
    except Exception:  # noqa: BLE001
        ws_mod = None

    if ws_mod is None:
        print("websocket-client not installed; using short-lived token")
        return access_token

    ws = ws_mod.create_connection(BASE.replace("http", "ws") + "/api/websocket", timeout=10)
    msg = json.loads(ws.recv())
    # auth_required
    ws.send(json.dumps({"type": "auth", "access_token": access_token}))
    msg = json.loads(ws.recv())
    if msg.get("type") != "auth_ok":
        print("ws auth failed", msg)
        ws.close()
        return access_token
    ws.send(
        json.dumps(
            {
                "id": 1,
                "type": "auth/long_lived_access_token",
                "client_name": "omledt-tests",
                "client_icon": "",
                "lifespan": 365,
            }
        )
    )
    msg = json.loads(ws.recv())
    ws.close()
    if msg.get("success"):
        return msg["result"]["token"]
    print("long-lived token failed", msg)
    return access_token


def write_env(token):
    path = os.path.abspath(ENV_FILE)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w") as f:
        f.write(f"HA_URL={BASE}\n")
        f.write(f"HA_TOKEN={token}\n")
    print("Wrote", path)


def run_verify():
    script = os.path.join(os.path.dirname(__file__), "verify_seed.py")
    os.system(f"{sys.executable} {script}")


def main():
    wait_for_ha()
    auth_code = onboard()
    token = get_access_token(auth_code)
    if not token:
        print("Could not obtain access token")
        sys.exit(1)
    token = create_long_lived_token(token)
    write_env(token)
    run_verify()


if __name__ == "__main__":
    main()
