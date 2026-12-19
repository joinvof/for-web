#!/usr/bin/env python3
"""Create categories and channels on a VOF (Stoat v0.16.5) server from a plain-text layout.

Usage (on the droplet):
  python3 vof-channels.py channels.txt                 # uses $VOF_SERVER_ID, or creates $VOF_SERVER_NAME
  python3 vof-channels.py channels.txt --dry-run       # show what would happen, change nothing

Env vars:
  VOF_API          API base (default https://chat.joinvof.com/api)
  VOF_EMAIL        admin login email (asked if unset)
  VOF_SERVER_ID    existing server id (from the browser URL /server/<ID>/...)
  VOF_SERVER_NAME  if no VOF_SERVER_ID: name of the server to create (e.g. "MarkZ VOF")
The password (and 2FA code, if on) is asked for at the prompt and never stored.

Layout file:
  # comment
  CATEGORY NAME                      <- line with no indent = category
    channel name                     <- indented = text channel
    announcements (read-only)        <- only admins can post
    Live Room (voice)                <- voice room
    rules (read-only) | Read before posting   <- text after | = description
Re-running is safe: channels that already exist (same name) are reused, not duplicated.
"""
import getpass, json, os, random, re, string, sys, time, urllib.request, urllib.error

API = os.environ.get("VOF_API", "https://chat.joinvof.com/api").rstrip("/")
TOKEN = None

# Permission bits (stoatchat v0.16.5 crates/core/permissions/src/models/channel.rs)
MANAGE_CHANNEL, MANAGE_SERVER, MANAGE_PERMISSIONS, MANAGE_ROLE, MANAGE_CUSTOMISATION = (1 << i for i in range(5))
SEND_MESSAGE = 1 << 22
MENTION_EVERYONE = 1 << 37
MEMBER_FORBIDDEN = MANAGE_CHANNEL | MANAGE_SERVER | MANAGE_PERMISSIONS | MANAGE_ROLE | MANAGE_CUSTOMISATION | MENTION_EVERYONE


def call(method, path, body=None, bot=None, ok=()):
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(API + path, data=data, method=method)
    req.add_header("Content-Type", "application/json")
    req.add_header("User-Agent", "vof-channels/1.0")
    if bot:
        req.add_header("x-bot-token", bot)
    elif TOKEN:
        req.add_header("x-session-token", TOKEN)
    for attempt in range(20):
        try:
            with urllib.request.urlopen(req, timeout=30) as r:
                raw = r.read()
                return json.loads(raw) if raw else None
        except urllib.error.HTTPError as e:
            msg = e.read().decode(errors="replace")
            if e.code in ok:
                return None
            if e.code == 429:
                try:
                    wait = json.loads(msg).get("retry_after", 10000) / 1000
                except ValueError:
                    wait = 10
                print(f"    (rate limited, waiting {wait:.0f}s...)", flush=True)
                time.sleep(wait + 0.5)
                continue
            sys.exit(f"\nAPI error {e.code} on {method} {path}: {msg[:300]}")
    sys.exit(f"\nGave up after repeated rate limits on {method} {path}")


def login():
    global TOKEN
    email = os.environ.get("VOF_EMAIL") or input("Admin email: ").strip()
    password = getpass.getpass("Password (hidden): ")
    res = call("POST", "/auth/session/login", {"email": email, "password": password, "friendly_name": "vof-channels script"})
    if res.get("result") == "MFA":
        code = input("2FA code from your authenticator app: ").strip()
        res = call("POST", "/auth/session/login", {"mfa_ticket": res["ticket"], "mfa_response": {"totp_code": code}, "friendly_name": "vof-channels script"})
    if res.get("result") != "Success":
        sys.exit(f"Login failed: {res.get('result')}")
    TOKEN = res["token"]
    print("Logged in.")


def parse(path):
    cats, cur = [], None
    for n, line in enumerate(open(path, encoding="utf-8"), 1):
        if not line.strip() or line.lstrip().startswith("#"):
            continue
        if not line[0].isspace():
            cur = {"title": line.strip()[:32], "channels": []}
            cats.append(cur)
            continue
        if cur is None:
            sys.exit(f"Line {n}: channel listed before any category")
        text, _, desc = line.strip().partition("|")
        flags = {f.strip().lower() for f in re.findall(r"\(([^)]*)\)", text)}
        name = re.sub(r"\([^)]*\)", "", text).strip()
        if not 1 <= len(name) <= 32:
            sys.exit(f"Line {n}: channel name must be 1-32 characters: {name!r}")
        cur["channels"].append({
            "name": name,
            "voice": "voice" in flags,
            "readonly": bool(flags & {"read-only", "readonly", "announce", "announcement"}),
            "description": desc.strip() or None,
        })
    return cats


def rand_id():
    return "".join(random.choice(string.ascii_uppercase + string.digits) for _ in range(26))


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    dry = "--dry-run" in sys.argv
    if len(args) != 1:
        sys.exit(__doc__)
    layout = parse(args[0])
    total = sum(len(c["channels"]) for c in layout)
    print(f"Layout: {len(layout)} categories, {total} channels.")
    for c in layout:
        print(f"  [{c['title']}]")
        for ch in c["channels"]:
            tags = (" (voice)" if ch["voice"] else "") + (" (read-only)" if ch["readonly"] else "")
            print(f"    - {ch['name']}{tags}")
    if dry:
        print("\nDry run: nothing changed.")
        return

    login()
    try:
        sid = os.environ.get("VOF_SERVER_ID")
        if not sid:
            name = os.environ.get("VOF_SERVER_NAME") or input("No VOF_SERVER_ID set. Name for a NEW server: ").strip()
            sid = call("POST", "/servers/create", {"name": name})["server"]["_id"]
            print(f"Created server {name!r} id={sid}")
        server = call("GET", f"/servers/{sid}")
        print(f"Server: {server['name']} ({sid})")

        # Existing channels by name, so re-runs don't duplicate.
        existing = {}
        for cid in server.get("channels", []):
            ch = call("GET", f"/channels/{cid}")
            existing.setdefault(ch.get("name", "").lower(), cid)

        placed, new_cats = set(), []
        for cat in layout:
            ids = []
            for ch in cat["channels"]:
                cid = existing.get(ch["name"].lower())
                if cid:
                    print(f"  = {ch['name']} (exists)")
                else:
                    body = {"type": "Voice" if ch["voice"] else "Text", "name": ch["name"]}
                    if ch["description"]:
                        body["description"] = ch["description"]
                    cid = call("POST", f"/servers/{sid}/channels", body)["_id"]
                    existing[ch["name"].lower()] = cid
                    print(f"  + {ch['name']}")
                if ch["readonly"]:
                    call("PUT", f"/channels/{cid}/permissions/default", {"permissions": {"allow": 0, "deny": SEND_MESSAGE}})
                    print(f"    read-only set on {ch['name']}")
                ids.append(cid)
                placed.add(cid)
            new_cats.append({"id": rand_id(), "title": cat["title"], "channels": ids})

        # Keep any old categories we didn't replace, minus channels we just placed.
        titles = {c["title"].lower() for c in layout}
        for old in server.get("categories") or []:
            if old["title"].lower() not in titles:
                left = [c for c in old["channels"] if c not in placed]
                if left:
                    new_cats.append({"id": old["id"], "title": old["title"], "channels": left})
        call("PATCH", f"/servers/{sid}", {"categories": new_cats})
        print("Categories saved.")

        # Members (default role) must never manage channels/server/roles.
        perms = server.get("default_permissions", 0)
        if perms & MEMBER_FORBIDDEN:
            call("PUT", f"/servers/{sid}/permissions/default", {"permissions": perms & ~MEMBER_FORBIDDEN})
            print("Removed manage/mention-everyone rights from regular members.")
        else:
            print("Regular members already cannot create or manage channels.")
        print(f"\nDone. Open https://chat.joinvof.com/server/{sid}")
    finally:
        call("POST", "/auth/session/logout")


if __name__ == "__main__":
    main()
