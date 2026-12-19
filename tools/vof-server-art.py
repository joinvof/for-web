#!/usr/bin/env python3
"""Set a VOF server's icon and/or banner.

Usage (on the droplet, next to vof-channels.py):
  VOF_SERVER_ID=<id> python3 vof-server-art.py --icon icon.png [--banner banner.png]
Logs in at a hidden prompt (same as vof-channels.py), uploads to the file server, then updates the server.
"""
import importlib.util, json, mimetypes, os, sys, time, urllib.error, urllib.request, uuid

here = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location("vofch", os.path.join(here, "vof-channels.py"))
vof = importlib.util.module_from_spec(spec)
spec.loader.exec_module(vof)

AUTUMN = os.environ.get("VOF_AUTUMN", vof.API.rsplit("/api", 1)[0] + "/autumn")


def upload(tag, path, bot=None):
    boundary = uuid.uuid4().hex
    name = os.path.basename(path)
    ctype = mimetypes.guess_type(name)[0] or "application/octet-stream"
    body = (f"--{boundary}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"{name}\"\r\n"
            f"Content-Type: {ctype}\r\n\r\n").encode() + open(path, "rb").read() + f"\r\n--{boundary}--\r\n".encode()
    req = urllib.request.Request(f"{AUTUMN}/{tag}", data=body, method="POST")
    req.add_header("Content-Type", f"multipart/form-data; boundary={boundary}")
    if bot:
        req.add_header("x-bot-token", bot)
    else:
        req.add_header("x-session-token", vof.TOKEN)
    req.add_header("User-Agent", "vof-server-art/1.0")
    for attempt in range(20):
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                return json.loads(r.read())["id"]
        except urllib.error.HTTPError as e:
            msg = e.read().decode(errors="replace")
            if e.code == 429:
                try:
                    wait = json.loads(msg).get("retry_after", 10000) / 1000
                except ValueError:
                    wait = 10
                print(f"    (rate limited, waiting {wait:.0f}s...)", flush=True)
                time.sleep(wait + 0.5)
                continue
            sys.exit(f"Upload of {name} failed: {e.code} {msg[:300]}")
    sys.exit(f"Gave up uploading {name} after repeated rate limits")


def main():
    args = sys.argv[1:]
    opts = {k: args[i + 1] for i, k in enumerate(args[:-1]) if k in ("--icon", "--banner")}
    sid = os.environ.get("VOF_SERVER_ID")
    if not sid or not opts:
        sys.exit(__doc__)
    for p in opts.values():
        if not os.path.isfile(p):
            sys.exit(f"File not found: {p}")
    vof.login()
    try:
        patch = {}
        if "--icon" in opts:
            patch["icon"] = upload("icons", opts["--icon"])
            print("Icon uploaded.")
        if "--banner" in opts:
            patch["banner"] = upload("banners", opts["--banner"])
            print("Banner uploaded.")
        vof.call("PATCH", f"/servers/{sid}", patch)
        print("Server updated. Refresh the app to see it.")
    finally:
        vof.call("POST", "/auth/session/logout")


if __name__ == "__main__":
    main()
