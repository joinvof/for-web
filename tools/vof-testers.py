#!/usr/bin/env python3
"""Set up the testers' private bug report channel on the MarkZ VOF server.

Usage (on the droplet):
  python3 vof-testers.py              # do everything below
  python3 vof-testers.py --dry-run    # log in and look things up, change nothing

1. Creates the role "Tester" (no extra powers anywhere else).
2. Creates the text channel "🐞 Bug Reports", in a staff/admin category if there is one,
   otherwise at the top of the channel list.
3. Hides it from Everyone; Tester, MODERATOR and ADMIN can read, write and attach files.
4. Gives Tester to MileHigh Trish and MHT, asking you to confirm each account first.
5. Posts and pins a short how-to, from the MarkZ Show bot.
6. Adds the channel to UPLOAD_CHANNEL_IDS in vof-guard.env, so VOF Guard lets testers who
   aren't Verified attach screenshots there (and only there), and restarts VOF Guard.
Re-running is safe: anything already done is kept.

Env vars: VOF_API and VOF_EMAIL (see vof-channels.py), and
  VOF_SERVER_ID    default: the MarkZ VOF server
  VOF_STAFF_ROLES  role ids that also get the channel (default: MODERATOR and ADMIN)
  VOF_TESTERS      names to give Tester to, comma separated (default "MileHigh Trish,MHT")
  STOAT_DIR        where compose.yml and vof-guard.env are (default /root/stoat)
"""
import importlib.util, os, shutil, subprocess, sys, time, uuid

here = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location("vofpins", os.path.join(here, "vof-pins.py"))
pins = importlib.util.module_from_spec(spec)
spec.loader.exec_module(pins)
vof = pins.vof  # one login session shared with the bot helpers

SERVER_ID = os.environ.get("VOF_SERVER_ID", "01MA15BH5YSRENYH3VDMBNZ1YG")
STAFF_ROLES = [r.strip() for r in os.environ.get("VOF_STAFF_ROLES", "01MA27XQCTNR21XF4FNG9XNQVH,01MA27RV2EGRNG4N75F9NPT0BM").split(",") if r.strip()]
TESTERS = [t.strip() for t in os.environ.get("VOF_TESTERS", "MileHigh Trish,MHT").split(",") if t.strip()]
STOAT_DIR = os.environ.get("STOAT_DIR", "/root/stoat")

ROLE_NAME, ROLE_COLOUR = "Tester", "#2EC4B6"
CHANNEL_NAME = "🐞 Bug Reports"
STAFF_WORDS = {"staff", "admin", "admins", "mod", "mods", "moderator", "moderators", "team"}

# Permission bits (stoatchat v0.16.5 crates/core/permissions/src/models/channel.rs)
VIEW, HISTORY, SEND, UPLOAD, REACT = 1 << 20, 1 << 21, vof.SEND_MESSAGE, 1 << 27, 1 << 29
CAN_REPORT = VIEW | HISTORY | SEND | UPLOAD | REACT

CARD = """# 🐞 Bug Reports
Thank you for helping us test VOF! If something looks wrong, breaks or confuses you, post it here. No bug is too small.

**Please include:**
1. 📸 A screenshot, if you can
2. 👉 What you tapped or clicked, and what happened
3. 📱 Phone or computer, and which browser (Chrome, Safari, Edge...)

**One bug per message** makes them easier to track.

🔑 **Can't log in?** Email admin@joinvof.com with the same details.

Only testers and staff can see this channel. Please never post your password or a login code, here or in a screenshot."""


def step(text):
    print(f"\n== {text}", flush=True)


def words(text):
    return set("".join(ch if ch.isalnum() else " " for ch in text.lower()).split())


def ensure_role(server, dry):
    rid = next((rid for rid, r in (server.get("roles") or {}).items() if r.get("name", "").lower() == ROLE_NAME.lower()), None)
    if rid:
        print(f"  = {ROLE_NAME} (exists)")
    elif dry:
        print(f"  + would create {ROLE_NAME}")
    else:
        rid = vof.call("POST", f"/servers/{SERVER_ID}/roles", {"name": ROLE_NAME})["id"]
        vof.call("PATCH", f"/servers/{SERVER_ID}/roles/{rid}", {"colour": ROLE_COLOUR})
        print(f"  + {ROLE_NAME}")
    return rid


def ensure_channel(server, dry):
    for cid in server.get("channels", []):
        if vof.call("GET", f"/channels/{cid}").get("name") == CHANNEL_NAME:
            print(f"  = {CHANNEL_NAME} (exists)")
            return cid
    cats = server.get("categories") or []
    home = next((c for c in cats if words(c["title"]) & STAFF_WORDS), None)
    where = f"in {home['title']}" if home else "at the top of the channel list"
    if dry:
        print(f"  + would create {CHANNEL_NAME} {where}")
        return None
    cid = vof.call("POST", f"/servers/{SERVER_ID}/channels", {
        "type": "Text", "name": CHANNEL_NAME, "description": "Testers: tell us what broke. Screenshots welcome.",
    })["_id"]
    print(f"  + {CHANNEL_NAME} {where}")
    # A channel in no category is shown above all categories.
    if home:
        home["channels"].append(cid)
        vof.call("PATCH", f"/servers/{SERVER_ID}", {"categories": cats})
    return cid


def set_permissions(server, cid, tester_role):
    roles = server.get("roles") or {}
    vof.call("PUT", f"/channels/{cid}/permissions/default", {"permissions": {"allow": 0, "deny": VIEW}})
    print("  - Everyone: hidden")
    for rid in [tester_role] + STAFF_ROLES:
        if rid != tester_role and rid not in roles:
            print(f"  ! No role with id {rid} on this server, skipped")
            continue
        vof.call("PUT", f"/channels/{cid}/permissions/{rid}", {"permissions": {"allow": CAN_REPORT, "deny": 0}})
        print(f"  + {ROLE_NAME if rid == tester_role else roles[rid]['name']}: read, write, attach files")


def give_role(tester_role, dry):
    """Returns the names nobody was found (or confirmed) for."""
    res = vof.call("GET", f"/servers/{SERVER_ID}/members")
    users = {u["_id"]: u for u in res["users"]}
    missing = []
    for want in TESTERS:
        hits = []
        for m in res["members"]:
            u = users.get(m["_id"]["user"], {})
            names = [u.get("username"), u.get("display_name"), m.get("nickname")]
            if not u.get("bot") and pins.norm(want) in {pins.norm(n) for n in names if n}:
                hits.append((m, u))
        given = False
        for m, u in hits:
            who = f"{u.get('display_name') or u['username']} ({u['username']}#{u.get('discriminator', '????')}, joined {str(m.get('joined_at', ''))[:10]})"
            if tester_role and tester_role in m.get("roles", []):
                print(f"  = {who} already has it")
                given = True
            elif dry:
                print(f"  + would ask to give it to {who}")
                given = True
            # Anyone can pick a look-alike name, so a person checks the account.
            elif input(f"  Give {ROLE_NAME} to {who}? [y/N] ").strip().lower() in ("y", "yes"):
                vof.call("PATCH", f"/servers/{SERVER_ID}/members/{u['_id']}", {"roles": m.get("roles", []) + [tester_role]})
                m.setdefault("roles", []).append(tester_role)
                print("  + done")
                given = True
        if not given:
            print(f"  ! {want}: " + ("not given" if hits else "no member with that name"))
            missing.append(want)
    return missing


def post_card(server, cid):
    bid, bot, _ = pins.setup_bot(SERVER_ID, server)
    msgs = vof.call("GET", f"/channels/{cid}/messages?limit=100&sort=Oldest", bot=bot)
    if isinstance(msgs, dict):
        msgs = msgs.get("messages", [])
    title = CARD.splitlines()[0]
    card = next((m for m in msgs if m["author"] == bid and (m.get("content") or "").startswith(title)), None)
    if not card:
        card = vof.call("POST", f"/channels/{cid}/messages", {"content": CARD, "nonce": uuid.uuid4().hex}, bot=bot)
        print("  + how-to posted")
    if card.get("pinned"):
        print("  = already pinned")
    else:
        vof.call("POST", f"/channels/{cid}/messages/{card['_id']}/pin", bot=bot)
        print("  + pinned")


def compose(*args, quiet=False):
    return subprocess.run(["docker", "compose", *args], cwd=STOAT_DIR, stdin=subprocess.DEVNULL, text=True,
                          stdout=subprocess.PIPE if quiet else None, stderr=subprocess.STDOUT if quiet else None)


def allow_uploads(cid):
    """Let VOF Guard accept files in this channel. Returns a problem to report, or None."""
    env_path = os.path.join(STOAT_DIR, "vof-guard.env")
    if not os.path.isfile(env_path):
        return f"{env_path} not found. Run this on the droplet."
    lines = open(env_path, encoding="utf-8").read().splitlines()
    key = "UPLOAD_CHANNEL_IDS="
    ids = [i.strip() for l in lines if l.startswith(key) for i in l[len(key):].split(",") if i.strip()]
    if cid in ids:
        print("  = channel already in vof-guard.env")
    else:
        backup = f"{env_path}.bak-{time.strftime('%Y%m%d-%H%M%S')}"
        shutil.copy2(env_path, backup)
        lines = [l for l in lines if not l.startswith(key)] + [key + ",".join(ids + [cid])]
        with open(env_path, "w", encoding="utf-8") as f:
            f.write("\n".join(lines) + "\n")
        print(f"  + channel added to vof-guard.env (backup {os.path.basename(backup)})")

    def supported():
        return compose("exec", "-T", "vof-guard", "grep", "-q", "UPLOAD_CHANNEL_IDS", "server.mjs", quiet=True).returncode == 0

    if not supported():
        print("  Updating VOF Guard, about a minute...", flush=True)
        if compose("build", "--no-cache", "vof-guard").returncode:
            return "VOF Guard did not build. The old one is still running."
    if compose("up", "-d", "vof-guard").returncode:
        return "VOF Guard did not restart."
    time.sleep(3)
    if not supported():
        return "VOF Guard is still the old version: merge the pull request into vof, then run this again."
    seen = compose("exec", "-T", "vof-guard", "printenv", "UPLOAD_CHANNEL_IDS", quiet=True)
    if seen.returncode or cid not in seen.stdout:
        return "VOF Guard did not pick up the new setting."
    print("  + testers can attach files in this channel")
    return None


def main():
    dry = "--dry-run" in sys.argv
    if [a for a in sys.argv[1:] if a != "--dry-run"]:
        sys.exit(__doc__)
    vof.login()
    try:
        server = vof.call("GET", f"/servers/{SERVER_ID}")
        print(f"Server: {server['name']}")
        step("Role")
        role = ensure_role(server, dry)
        step("Channel")
        cid = ensure_channel(server, dry)
        if not dry:
            step("Who can see it")
            set_permissions(server, cid, role)
            step("Pinned how-to")
            post_card(server, cid)
        step("Testers")
        missing = give_role(role, dry)
    finally:
        vof.call("POST", "/auth/session/logout")
    if dry:
        print("\nDry run: nothing changed.")
        return
    step("Screenshots")
    problem = allow_uploads(cid)
    print()
    if missing:
        print(f"Still to do: give {ROLE_NAME} to {', '.join(missing)} in the app (tap the member > Roles).")
    if problem:
        sys.exit(f"!! Everything else is set up, but non-Verified testers can't attach screenshots yet.\n   {problem}")
    print(f"Done. Open https://chat.joinvof.com/server/{SERVER_ID}/channel/{cid}")


if __name__ == "__main__":
    main()
