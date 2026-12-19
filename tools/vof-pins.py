#!/usr/bin/env python3
"""Post a welcome card (banner image on top + text) into each channel and pin it.

Usage (on the droplet, next to vof-channels.py):
  VOF_SERVER_ID=<id> python3 vof-pins.py pins/            # post + pin every card not posted yet
  VOF_SERVER_ID=<id> python3 vof-pins.py pins/ --dry-run  # show which channel each card goes to
  VOF_SERVER_ID=<id> python3 vof-pins.py pins/ --fresh    # DELETE every message in every channel,
                                                          # then post all cards again

Cards are posted by a bot account (default "MarkZShow", shown as "MarkZ Show" with the show
logo) that the script creates, adds to the server and gives the ADMIN role. You log in as the
server owner; the bot's token never leaves the droplet. The "X pinned a message" notices are
kept (they're clickable); add --no-pin-notice to remove them.
--redo=daily-links.md re-posts just that card (new image/text), keeps it pinned.
--repin unpins and re-pins every posted card to bring the pin notices back.

Each card is a .md file:
  channel: Coffee with MarkZ        <- channel name (emoji prefix optional)
  image: coffee-with-markz.png      <- optional, same folder
  ---
  card text (markdown)
Posted cards are remembered in pins/.posted.json so re-runs don't duplicate.

Env: VOF_BOT_NAME (username, default MarkZShow), VOF_BOT_DISPLAY (default "MarkZ Show"),
     VOF_BOT_AVATAR (image file, default art/markz-show-icon-512.png), VOF_BOT_ROLE (default ADMIN).
"""
import importlib.util, json, os, sys, uuid

here = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location("vofch", os.path.join(here, "vof-channels.py"))
vof = importlib.util.module_from_spec(spec)
spec.loader.exec_module(vof)
spec = importlib.util.spec_from_file_location("vofart", os.path.join(here, "vof-server-art.py"))
art = importlib.util.module_from_spec(spec)
spec.loader.exec_module(art)
art.vof = vof  # share the login session

BOT_NAME = os.environ.get("VOF_BOT_NAME", "MarkZShow")
BOT_DISPLAY = os.environ.get("VOF_BOT_DISPLAY", "MarkZ Show")
BOT_AVATAR = os.environ.get("VOF_BOT_AVATAR", os.path.join(here, "art", "markz-show-icon-512.png"))
BOT_ROLE = os.environ.get("VOF_BOT_ROLE", "ADMIN")


def norm(name):
    return "".join(ch for ch in name.lower() if ch.isalnum())


def load_cards(folder):
    cards = []
    for fn in sorted(os.listdir(folder)):
        if not fn.endswith(".md"):
            continue
        head, sep, body = open(os.path.join(folder, fn), encoding="utf-8").read().partition("\n---\n")
        if not sep:
            sys.exit(f"{fn}: missing '---' line between header and text")
        meta = dict(l.split(":", 1) for l in head.splitlines() if ":" in l)
        meta = {k.strip().lower(): v.strip() for k, v in meta.items()}
        if "channel" not in meta:
            sys.exit(f"{fn}: missing 'channel:' line")
        img = meta.get("image")
        if img and not os.path.isfile(os.path.join(folder, img)):
            sys.exit(f"{fn}: image not found: {img}")
        if len(body.strip()) > 2000:
            sys.exit(f"{fn}: text is {len(body.strip())} characters; the limit is 2000")
        cards.append({"file": fn, "channel": meta["channel"], "image": img and os.path.join(folder, img), "text": body.strip()})
    return cards


def setup_bot(sid, server):
    """Find or create the posting bot, make sure it's in the server with the staff role. Returns (bot_id, token)."""
    owned = vof.call("GET", "/bots/@me")
    users = {u["_id"]: u for u in owned.get("users", [])}
    bot = next((b for b in owned.get("bots", []) if users.get(b["_id"], {}).get("username", "").lower() == BOT_NAME.lower()), None)
    if not bot:
        bot = vof.call("POST", "/bots/create", {"name": BOT_NAME})
        print(f"Created bot {BOT_NAME}.")
    bid, token = bot["_id"], bot["token"]
    me = vof.call("GET", "/users/@me", bot=token)
    patch = {}
    if me.get("display_name") != BOT_DISPLAY:
        patch["display_name"] = BOT_DISPLAY
    if not me.get("avatar") and os.path.isfile(BOT_AVATAR):
        patch["avatar"] = art.upload("avatars", BOT_AVATAR, bot=token)
    if patch:
        vof.call("PATCH", "/users/@me", patch, bot=token)
        print(f"Bot profile set: {BOT_DISPLAY}.")
    members = vof.call("GET", f"/servers/{sid}/members")
    member_ids = {m["_id"]["user"] for m in members.get("members", [])}
    if bid not in member_ids:
        vof.call("POST", f"/bots/{bid}/invite", {"server": sid})
        print("Bot added to the server.")
    role_id = next((rid for rid, r in (server.get("roles") or {}).items() if r.get("name", "").lower() == BOT_ROLE.lower()), None)
    if not role_id:
        sys.exit(f"No role named {BOT_ROLE!r} on the server. Set VOF_BOT_ROLE to your admin role's name.")
    vof.call("PATCH", f"/servers/{sid}/members/{bid}", {"roles": [role_id]})
    return bid, token, role_id


def let_role_post(chan, role_id):
    """Read-only channels deny Send Messages for everyone, staff roles included. Allow it for the staff role."""
    send = vof.SEND_MESSAGE
    if not ((chan.get("default_permissions") or {}).get("d", 0) & send):
        return
    cur = (chan.get("role_permissions") or {}).get(role_id) or {}
    allow, deny = cur.get("a", 0), cur.get("d", 0)
    if allow & send:
        return
    vof.call("PUT", f"/channels/{chan['_id']}/permissions/{role_id}", {"permissions": {"allow": allow | send, "deny": deny & ~send}})
    print(f"  {BOT_ROLE} can now post in {chan.get('name')}")


def wipe_channel(cid):
    """Delete every message in a channel (as the logged-in owner)."""
    n = 0
    while True:
        msgs = vof.call("GET", f"/channels/{cid}/messages?limit=100")
        if isinstance(msgs, dict):
            msgs = msgs.get("messages", [])
        if not msgs:
            return n
        ids = [m["_id"] for m in msgs]
        vof.call("DELETE", f"/channels/{cid}/messages/bulk", {"ids": ids})
        n += len(ids)


def remove_notices(cid, kind):
    msgs = vof.call("GET", f"/channels/{cid}/messages?limit=10")
    if isinstance(msgs, dict):
        msgs = msgs.get("messages", [])
    for m in msgs:
        if (m.get("system") or {}).get("type") == kind:
            vof.call("DELETE", f"/channels/{cid}/messages/{m['_id']}")


def remove_pin_notices(cid):
    remove_notices(cid, "message_pinned")


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    dry = "--dry-run" in sys.argv
    fresh = "--fresh" in sys.argv
    keep_quiet = "--no-pin-notice" in sys.argv
    repin = "--repin" in sys.argv
    redo = [a.split("=", 1)[1] for a in sys.argv[1:] if a.startswith("--redo=")]
    sid = os.environ.get("VOF_SERVER_ID")
    if len(args) != 1 or not sid:
        sys.exit(__doc__)
    folder = args[0]
    cards = load_cards(folder)
    state_path = os.path.join(folder, ".posted.json")
    posted = {} if fresh else (json.load(open(state_path)) if os.path.exists(state_path) else {})
    for fn in redo:
        if fn not in {c["file"] for c in cards}:
            sys.exit(f"--redo: no card file named {fn}")
    todo = [c for c in cards if c["file"] not in posted or c["file"] in redo]
    print(f"{len(cards)} cards, {len(todo)} to post." + (" FRESH: every message in every channel will be deleted first." if fresh else ""))
    if dry:
        for c in todo:
            print(f"  {c['file']} -> {c['channel']}" + (f" (+ {os.path.basename(c['image'])})" if c["image"] else ""))
        return
    if fresh and input("Type DELETE to wipe all messages in all channels: ").strip() != "DELETE":
        sys.exit("Cancelled.")
    if not todo and not fresh and not repin:
        return
    vof.login()
    try:
        server = vof.call("GET", f"/servers/{sid}")
        by_name, chans = {}, {}
        for cid in server.get("channels", []):
            chans[cid] = vof.call("GET", f"/channels/{cid}")
            by_name[norm(chans[cid].get("name", ""))] = cid
        bid, bot, role_id = setup_bot(sid, server)
        for chan in chans.values():
            let_role_post(chan, role_id)
        if fresh:
            for cid in server.get("channels", []):
                n = wipe_channel(cid)
                if n:
                    print(f"  - cleared {n} messages")
            json.dump({}, open(state_path, "w"))
        if repin:
            # Unpin + pin again so a clickable "MarkZ Show pinned a message" notice shows in each channel.
            for c in cards:
                ids = posted.get(c["file"])
                if not isinstance(ids, dict):
                    continue
                key = norm(c["channel"])
                cid = by_name.get(key) or next((v for k, v in by_name.items() if k.endswith(key)), None)
                vof.call("DELETE", f"/channels/{cid}/messages/{ids['text']}/pin", bot=bot)
                remove_notices(cid, "message_unpinned")
                vof.call("POST", f"/channels/{cid}/messages/{ids['text']}/pin", bot=bot)
                print(f"  * {c['channel']}: pin notice added")
        for c in todo:
            key = norm(c["channel"])
            cid = by_name.get(key) or next((v for k, v in by_name.items() if k.endswith(key)), None)
            if not cid:
                print(f"  ! {c['file']}: no channel named {c['channel']!r}, skipped")
                continue
            old = posted.get(c["file"])
            if c["file"] in redo and isinstance(old, dict):
                # Replace this card: delete its old image/text messages and their pin notice.
                for mid in old.values():
                    vof.call("DELETE", f"/channels/{cid}/messages/{mid}", ok=(404,))
                remove_pin_notices(cid)
            ids = {}
            if c["image"]:
                # Image goes first as its own message so it shows above the text.
                att = art.upload("attachments", c["image"], bot=bot)
                ids["image"] = vof.call("POST", f"/channels/{cid}/messages", {"attachments": [att], "nonce": uuid.uuid4().hex}, bot=bot)["_id"]
            ids["text"] = vof.call("POST", f"/channels/{cid}/messages", {"content": c["text"], "nonce": uuid.uuid4().hex}, bot=bot)["_id"]
            vof.call("POST", f"/channels/{cid}/messages/{ids['text']}/pin", bot=bot)
            if keep_quiet:
                remove_pin_notices(cid)
            posted[c["file"]] = ids
            json.dump(posted, open(state_path, "w"), indent=1)
            print(f"  + {c['channel']}: posted and pinned")
        print("Done.")
    finally:
        vof.call("POST", "/auth/session/logout")


if __name__ == "__main__":
    main()
