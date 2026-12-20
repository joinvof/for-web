#!/usr/bin/env python3
"""Make a private staff channel in the MarkZ server and send the move bot's alerts there.

Run on the droplet, in /root/stoat:
  python3 staff-channel.py            # makes "🛡 Staff Alerts" (or reuses it), then points the bot at it
  python3 staff-channel.py --dry-run  # show what it would do

Only the Admin and Moderator roles and the move bot can see the channel.
You log in as yourself (password and 2FA code typed at hidden prompts, never stored).
Re-running is safe.
"""
import getpass, json, os, re, subprocess, sys, time, urllib.error, urllib.request

API = os.environ.get("VOF_API", "https://chat.joinvof.com/api").rstrip("/")
SERVER = os.environ.get("VOF_SERVER_ID", "01MA15BH5YSRENYH3VDMBNZ1YG")
NAME = os.environ.get("STAFF_CHANNEL", "🛡 Staff Alerts")
ENV_FILE = "vof-migrate.env"

VIEW, HISTORY, SEND, EMBEDS = 1 << 20, 1 << 21, 1 << 22, 1 << 26
STAFF_ALLOW = VIEW | HISTORY | SEND | EMBEDS
TOKEN = None


def call(method, path, body=None, bot=None):
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(API + path, data=data, method=method)
    req.add_header("Content-Type", "application/json")
    req.add_header("User-Agent", "vof-staff-channel/1.0")
    if bot:
        req.add_header("x-bot-token", bot)
    elif TOKEN:
        req.add_header("x-session-token", TOKEN)
    for _ in range(10):
        try:
            with urllib.request.urlopen(req, timeout=30) as r:
                raw = r.read()
                return json.loads(raw) if raw else None
        except urllib.error.HTTPError as e:
            msg = e.read().decode(errors="replace")
            if e.code == 429:
                time.sleep(json.loads(msg or "{}").get("retry_after", 5000) / 1000 + 0.5)
                continue
            sys.exit(f"API error {e.code} on {method} {path}: {msg[:300]}")
    sys.exit(f"Rate limited too long on {method} {path}")


def env_value(key):
    try:
        for line in open(ENV_FILE, encoding="utf-8"):
            if line.startswith(key + "="):
                return line.split("=", 1)[1].strip()
    except FileNotFoundError:
        sys.exit(f"No {ENV_FILE} here. Run this in /root/stoat after installing the move bot.")
    return ""


def login():
    global TOKEN
    email = os.environ.get("VOF_EMAIL") or input("Your VOF login email: ").strip()
    password = getpass.getpass("Password (hidden): ")
    res = call("POST", "/auth/session/login", {"email": email, "password": password, "friendly_name": "staff-channel script"})
    if res.get("result") == "MFA":
        code = getpass.getpass("2FA code (hidden): ").strip()
        res = call("POST", "/auth/session/login", {"mfa_ticket": res["ticket"], "mfa_response": {"totp_code": code}, "friendly_name": "staff-channel script"})
    if res.get("result") != "Success":
        sys.exit(f"Login failed: {res.get('result')}")
    TOKEN = res["token"]


def logout():
    try:
        call("POST", "/auth/session/logout")
    except SystemExit:
        pass


def main():
    dry = "--dry-run" in sys.argv
    bot_token = env_value("VOF_BOT_TOKEN")
    if not bot_token:
        sys.exit(f"No VOF_BOT_TOKEN in {ENV_FILE}.")
    bot = call("GET", "/users/@me", bot=bot_token)
    staff_roles = [r for r in (env_value("ADMIN_ROLE_ID"), env_value("MOD_ROLE_ID")) if r]

    login()
    try:
        server = call("GET", f"/servers/{SERVER}")
        roles = server.get("roles", {})
        bot_member = call("GET", f"/servers/{SERVER}/members/{bot['_id']}")
        bot_roles = bot_member.get("roles", [])
        if not bot_roles:
            sys.exit(f"The bot {bot['username']} has no role in the server. Give it its role first.")
        allow_roles = staff_roles + [r for r in bot_roles if r not in staff_roles]
        print(f"Server: {server['name']}")
        print("Can see the channel: " + ", ".join(roles.get(r, {}).get("name", r) for r in allow_roles))

        want = re.sub(r"[^\w]", "", NAME.lower())
        existing = None
        for cid in server.get("channels", []):
            ch = call("GET", f"/channels/{cid}")
            if re.sub(r"[^\w]", "", (ch.get("name") or "").lower()) == want:
                existing = ch
                break
        if dry:
            print(f"Would {'reuse' if existing else 'make'} channel {NAME!r}, hide it from everyone else, and set ALERT_CHANNEL.")
            return
        if existing:
            cid = existing["_id"]
            print(f"Reusing channel {existing['name']} ({cid})")
        else:
            ch = call("POST", f"/servers/{SERVER}/channels", {"type": "Text", "name": NAME,
                       "description": "Alerts from VOF bots. Staff only."})
            cid = ch["_id"]
            print(f"Made channel {NAME} ({cid})")

        call("PUT", f"/channels/{cid}/permissions/default", {"permissions": {"allow": 0, "deny": VIEW}})
        for rid in allow_roles:
            call("PUT", f"/channels/{cid}/permissions/{rid}", {"permissions": {"allow": STAFF_ALLOW, "deny": 0}})
        print("Hidden from everyone except those roles.")
        print("(It isn't in a category. Drag it where you like in Server Settings > Channels.)")
    finally:
        logout()

    lines = open(ENV_FILE, encoding="utf-8").read().splitlines()
    lines = [l for l in lines if not l.startswith("ALERT_CHANNEL=")] + [f"ALERT_CHANNEL={NAME}"]
    with open(ENV_FILE, "w", encoding="utf-8") as f:
        f.write("\n".join(lines) + "\n")
    os.chmod(ENV_FILE, 0o600)
    print(f"Set ALERT_CHANNEL={NAME} in {ENV_FILE}. Restarting the move bot...")
    subprocess.run(["docker", "compose", "up", "-d", "vof-migrate"], check=False)
    print("Done. Bot alerts now go to that channel.")


if __name__ == "__main__":
    main()
