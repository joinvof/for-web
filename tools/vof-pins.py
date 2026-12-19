#!/usr/bin/env python3
"""Post a welcome card (text + optional banner image) into each channel and pin it.

Usage (on the droplet, next to vof-channels.py):
  VOF_SERVER_ID=<id> python3 vof-pins.py pins/            # post + pin every card not posted yet
  VOF_SERVER_ID=<id> python3 vof-pins.py pins/ --dry-run  # show which channel each card goes to

Each card is a .md file:
  channel: Coffee with MarkZ        <- channel name (emoji prefix optional)
  image: coffee-with-markz.png      <- optional, same folder
  ---
  card text (markdown)
Posted cards are remembered in pins/.posted.json so re-runs don't duplicate. Delete a line there to re-post.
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


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    dry = "--dry-run" in sys.argv
    sid = os.environ.get("VOF_SERVER_ID")
    if len(args) != 1 or not sid:
        sys.exit(__doc__)
    folder = args[0]
    cards = load_cards(folder)
    state_path = os.path.join(folder, ".posted.json")
    posted = json.load(open(state_path)) if os.path.exists(state_path) else {}
    # Not posted yet, or posted in the old layout (image under the text).
    todo = [c for c in cards if c["file"] not in posted or (c["image"] and isinstance(posted[c["file"]], str))]
    print(f"{len(cards)} cards, {len(todo)} to post.")
    if dry:
        for c in todo:
            print(f"  {c['file']} -> {c['channel']}" + (f" (+ {os.path.basename(c['image'])})" if c["image"] else ""))
        return
    if not todo:
        return
    vof.login()
    try:
        server = vof.call("GET", f"/servers/{sid}")
        by_name = {}
        for cid in server.get("channels", []):
            by_name[norm(vof.call("GET", f"/channels/{cid}").get("name", ""))] = cid
        for c in todo:
            key = norm(c["channel"])
            cid = by_name.get(key) or next((v for k, v in by_name.items() if k.endswith(key)), None)
            if not cid:
                print(f"  ! {c['file']}: no channel named {c['channel']!r}, skipped")
                continue
            old = posted.get(c["file"])
            if isinstance(old, str):  # old layout: one message with the image under the text
                vof.call("DELETE", f"/channels/{cid}/messages/{old}")
            ids = {}
            if c["image"]:
                # Image goes first as its own message so it shows above the text.
                att = art.upload("attachments", c["image"])
                ids["image"] = vof.call("POST", f"/channels/{cid}/messages", {"attachments": [att], "nonce": uuid.uuid4().hex})["_id"]
            ids["text"] = vof.call("POST", f"/channels/{cid}/messages", {"content": c["text"], "nonce": uuid.uuid4().hex})["_id"]
            vof.call("POST", f"/channels/{cid}/messages/{ids['text']}/pin")
            posted[c["file"]] = ids
            json.dump(posted, open(state_path, "w"), indent=1)
            print(f"  + {c['channel']}: " + ("re-posted with image on top" if old else "posted and pinned"))
        print("Done.")
    finally:
        vof.call("POST", "/auth/session/logout")


if __name__ == "__main__":
    main()
