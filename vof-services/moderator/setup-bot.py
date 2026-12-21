#!/usr/bin/env python3
"""Add the moderation bot to the MarkZ server and give it its role.

install.sh runs this for you. By hand, in /root/stoat:
  python3 setup-bot.py            # add the bot, make its role, let it into Staff Alerts
  python3 setup-bot.py --dry-run  # show what it would do

You log in as yourself (password and 2FA code typed at hidden prompts, never stored).
Re-running is safe: it only does what is still missing.
"""
import getpass, json, os, re, sys, time, urllib.error, urllib.request

API = os.environ.get("VOF_API", "https://chat.joinvof.com/api").rstrip("/")
ENV_FILE = os.environ.get("VOF_MOD_ENV", "vof-moderator.env")
ROLE = "VOF Guard"

VIEW, HISTORY, SEND = 1 << 20, 1 << 21, 1 << 22
MANAGE_CHANNEL, KICK, BAN, TIMEOUT = 1 << 0, 1 << 6, 1 << 7, 1 << 8
MANAGE_MESSAGES, BYPASS_SLOWMODE = 1 << 23, 1 << 39
ALLOW = VIEW | HISTORY | SEND | MANAGE_MESSAGES | TIMEOUT | MANAGE_CHANNEL | BYPASS_SLOWMODE
STAFF = KICK | BAN | TIMEOUT | MANAGE_MESSAGES
TOKEN = None


def call(method, path, body=None, bot=None, missing_ok=False):
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(API + path, data=data, method=method)
    req.add_header("Content-Type", "application/json")
    req.add_header("User-Agent", "vof-moderator-setup/1.0")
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
            if e.code == 404 and missing_ok:
                return None
            sys.exit(f"API error {e.code} on {method} {path}: {msg[:300]}")
    sys.exit(f"Rate limited too long on {method} {path}")


def settings():
    out = {}
    try:
        for line in open(ENV_FILE, encoding="utf-8"):
            if "=" in line and not line.startswith("#"):
                k, v = line.rstrip("\n").split("=", 1)
                out[k] = v.strip()
    except FileNotFoundError:
        sys.exit(f"No {ENV_FILE} here. Run install.sh first.")
    return out


def login():
    global TOKEN
    email = os.environ.get("VOF_EMAIL") or input("Your VOF login email: ").strip()
    password = getpass.getpass("Password (hidden): ")
    name = "moderation bot setup"
    res = call("POST", "/auth/session/login", {"email": email, "password": password, "friendly_name": name})
    if res.get("result") == "MFA":
        code = getpass.getpass("2FA code (hidden): ").strip()
        res = call("POST", "/auth/session/login", {"mfa_ticket": res["ticket"], "mfa_response": {"totp_code": code}, "friendly_name": name})
    if res.get("result") != "Success":
        sys.exit(f"Login failed: {res.get('result')}")
    TOKEN = res["token"]


def new_order(roles, mine):
    """Role ids, highest first, with the bot's role just under the lowest staff role.
    None if no member role sits above the bot. (Roles ranked among the staff roles,
    such as VOF Verify's, are not member roles.)"""
    order = sorted(roles, key=lambda r: roles[r].get("rank", 0))
    staff = [r for r in order if r != mine and roles[r].get("permissions", {}).get("a", 0) & STAFF]
    rest = [r for r in order if r != mine]
    at = rest.index(staff[-1]) + 1 if staff else 0
    if order.index(mine) <= at:
        return None
    return rest[:at] + [mine] + rest[at:]


def simple(name):
    return re.sub(r"[^\w]", "", (name or "").lower())


def main():
    dry = "--dry-run" in sys.argv
    env = settings()
    sid, token = env.get("VOF_SERVER_ID"), env.get("VOF_BOT_TOKEN")
    if not sid or not token:
        sys.exit(f"{ENV_FILE} needs VOF_SERVER_ID and VOF_BOT_TOKEN.")
    bot = call("GET", "/users/@me", bot=token)
    print(f"Bot: {bot['username']}#{bot['discriminator']}")

    login()
    try:
        server = call("GET", f"/servers/{sid}")
        print(f"Server: {server['name']}")
        member = call("GET", f"/servers/{sid}/members/{bot['_id']}", missing_ok=True)
        rid = next((i for i, r in (server.get("roles") or {}).items() if r["name"] == ROLE), None)
        if dry:
            print(f"Bot is {'already' if member else 'NOT yet'} in the server; role {ROLE!r} {'exists' if rid else 'would be made'}.")
            print("Nothing changed.")
            return

        if not member:
            call("POST", f"/bots/{bot['_id']}/invite", {"server": sid})
            member = call("GET", f"/servers/{sid}/members/{bot['_id']}")
            print("+ Added the bot to the server")
        if not rid:
            rid = call("POST", f"/servers/{sid}/roles", {"name": ROLE})["id"]
            print(f"+ Made the role {ROLE!r}")
        call("PUT", f"/servers/{sid}/permissions/{rid}", {"permissions": {"allow": ALLOW, "deny": 0}})
        roles = call("GET", f"/servers/{sid}")["roles"]
        order = new_order(roles, rid)
        if order:
            call("PATCH", f"/servers/{sid}/roles/ranks", {"ranks": order})
            print("+ Placed the role above the member roles, under your staff roles")
        if rid not in member.get("roles", []):
            call("PATCH", f"/servers/{sid}/members/{bot['_id']}", {"roles": member.get("roles", []) + [rid]})
            print("+ Gave the bot its role")

        want = simple(env.get("ALERT_CHANNEL", "Staff Alerts"))
        for cid in server.get("channels", []):
            ch = call("GET", f"/channels/{cid}", missing_ok=True)
            if ch and simple(ch.get("name")) == want:
                call("PUT", f"/channels/{cid}/permissions/{rid}", {"permissions": {"allow": VIEW | HISTORY | SEND, "deny": 0}})
                print(f"+ The bot can post in {ch['name']}")
                break
        else:
            print(f"!! No channel named {env.get('ALERT_CHANNEL')!r}. Make it private in the app, then run this again.")
        print("Done.")
    finally:
        try:
            call("POST", "/auth/session/logout")
        except SystemExit:
            pass


if __name__ == "__main__":
    main()
