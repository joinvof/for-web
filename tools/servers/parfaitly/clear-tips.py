#!/usr/bin/env python3
"""One-off: clear the Tips and Tutorials channel so the new numbered tip cards can be posted in order.
Run from tools/: VOF_SERVER_ID=<id> python3 servers/parfaitly/clear-tips.py"""
import importlib.util, json, os
spec = importlib.util.spec_from_file_location("v", "vof-channels.py"); v = importlib.util.module_from_spec(spec); spec.loader.exec_module(v)
SID = os.environ["VOF_SERVER_ID"]
STATE = "servers/parfaitly/pins/.posted.json"
v.login()
try:
    s = v.call("GET", f"/servers/{SID}")
    cid = next(c for c in s["channels"] if "tipsandtutorials" in "".join(ch for ch in v.call("GET", f"/channels/{c}")["name"].lower() if ch.isalnum()))
    n = 0
    while True:
        msgs = v.call("GET", f"/channels/{cid}/messages?limit=100")
        msgs = msgs.get("messages", []) if isinstance(msgs, dict) else msgs
        if not msgs:
            break
        v.call("DELETE", f"/channels/{cid}/messages/bulk", {"ids": [m["_id"] for m in msgs]})
        n += len(msgs)
    print(f"Cleared {n} messages from Tips and Tutorials.")
    if os.path.exists(STATE):
        posted = json.load(open(STATE))
        posted = {k: val for k, val in posted.items() if not k.startswith("tips-")}
        json.dump(posted, open(STATE, "w"), indent=1)
        print("Forgot the old tip cards in .posted.json.")
finally:
    v.call("POST", "/auth/session/logout")
