#!/usr/bin/env python3
"""Create or update a VOF server's roles from a plain-text list.

Usage (on the droplet, next to vof-channels.py):
  VOF_SERVER_ID=<id> python3 vof-roles.py roles.txt            # create/update roles
  VOF_SERVER_ID=<id> python3 vof-roles.py roles.txt --dry-run  # show what would happen
  VOF_SERVER_ID=<id> python3 vof-roles.py roles.txt --top      # also rank these roles above all others

roles.txt, one role per line, highest rank first:
  # name | colour | hoist | permission, permission, ... | icon (optional)
  Team | #EF476F | hoist | ManageChannel, KickMembers, BanMembers
  Beta Tester | #FFC43D | hoist |
"hoist" shows the role as its own group in the member list (leave blank to not).
The colour can be a CSS gradient, e.g. linear-gradient(90deg, #EF476F, #3D5AFE).
The icon is a square PNG next to roles.txt (or a path relative to it); it is the small
badge shown beside the member's name.
--top moves the roles in the file to the top of the server's role list, in file order,
and keeps every other role's order. Without it, a newly created role starts at the bottom.
Permission names are the ones in the app's role editor (stoat.js definitions), e.g.
ManageMessages, TimeoutMembers, AssignRoles, MentionEveryone.
Re-running is safe: a role that already exists (same name) is updated, not duplicated.
Roles are given to people in the app (right-click a member > Roles).
"""
import importlib.util, os, sys

here = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location("vofch", os.path.join(here, "vof-channels.py"))
vof = importlib.util.module_from_spec(spec)
spec.loader.exec_module(vof)
spec = importlib.util.spec_from_file_location("vofart", os.path.join(here, "vof-server-art.py"))
art = importlib.util.module_from_spec(spec)
spec.loader.exec_module(art)
art.vof = vof  # share one login session with the upload helper

# Bit positions from stoat.js lib/permissions/definitions.js (Stoat v0.16.5).
BITS = {
    "ManageChannel": 0, "ManageServer": 1, "ManagePermissions": 2, "ManageRole": 3,
    "ManageCustomisation": 4, "KickMembers": 6, "BanMembers": 7, "TimeoutMembers": 8,
    "AssignRoles": 9, "ChangeNickname": 10, "ManageNicknames": 11, "ChangeAvatar": 12,
    "RemoveAvatars": 13, "ViewChannel": 20, "ReadMessageHistory": 21, "SendMessage": 22,
    "ManageMessages": 23, "ManageWebhooks": 24, "InviteOthers": 25, "SendEmbeds": 26,
    "UploadFiles": 27, "Masquerade": 28, "React": 29, "Connect": 30, "Speak": 31,
    "Video": 32, "MuteMembers": 33, "DeafenMembers": 34, "MoveMembers": 35, "Listen": 36,
    "MentionEveryone": 37, "MentionRoles": 38,
}


def parse(path):
    roles = []
    for n, line in enumerate(open(path, encoding="utf-8"), 1):
        if not line.strip() or line.lstrip().startswith("#"):
            continue
        parts = [p.strip() for p in line.split("|")] + ["", "", "", ""]
        name, colour, hoist, perms, icon = parts[:5]
        if icon:
            icon = os.path.join(os.path.dirname(os.path.abspath(path)), icon)
            if not os.path.isfile(icon):
                sys.exit(f"Line {n}: icon file not found: {icon}")
        if not 1 <= len(name) <= 32:
            sys.exit(f"Line {n}: role name must be 1-32 characters: {name!r}")
        allow = 0
        for p in filter(None, (x.strip() for x in perms.split(","))):
            if p not in BITS:
                sys.exit(f"Line {n}: unknown permission {p!r}. Known: {', '.join(BITS)}")
            allow |= 1 << BITS[p]
        roles.append({"name": name, "colour": colour or None, "hoist": hoist.lower() == "hoist", "allow": allow, "perms": perms, "icon": icon or None})
    return roles


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    sid = os.environ.get("VOF_SERVER_ID")
    if len(args) != 1 or not sid:
        sys.exit(__doc__)
    roles = parse(args[0])
    for r in roles:
        print(f"  {r['name']}  {r['colour'] or ''}{'  (shown separately)' if r['hoist'] else ''}{'  icon ' + os.path.basename(r['icon']) if r['icon'] else ''}\n      {r['perms'] or 'no extra permissions'}")
    if "--dry-run" in sys.argv:
        print("\nDry run: nothing changed.")
        return
    vof.login()
    try:
        server = vof.call("GET", f"/servers/{sid}")
        have = {r.get("name", "").lower(): rid for rid, r in (server.get("roles") or {}).items()}
        # New roles are created in file order, so the first line ends up ranked highest.
        for r in roles:
            rid = have.get(r["name"].lower())
            if rid:
                print(f"  = {r['name']} (exists, updating)")
            else:
                rid = vof.call("POST", f"/servers/{sid}/roles", {"name": r["name"]})["id"]
                print(f"  + {r['name']}")
            edit = {"name": r["name"], "hoist": r["hoist"]}
            if r["colour"]:
                edit["colour"] = r["colour"]
            if r["icon"]:
                edit["icon"] = art.upload("icons", r["icon"])
            vof.call("PATCH", f"/servers/{sid}/roles/{rid}", edit)
            vof.call("PUT", f"/servers/{sid}/permissions/{rid}", {"permissions": {"allow": r["allow"], "deny": 0}})
            r["id"] = rid
        if "--top" in sys.argv:
            current = vof.call("GET", f"/servers/{sid}").get("roles") or {}
            mine = [r["id"] for r in roles]
            others = sorted((rid for rid in current if rid not in mine), key=lambda rid: current[rid].get("rank", 0))
            if vof.call("PATCH", f"/servers/{sid}/roles/ranks", {"ranks": mine + others}, ok=(404, 405)) is None:
                print("  ! Could not reorder roles here. Drag them to the top in the app: Server settings > Roles.")
            else:
                print("  ^ Moved to the top of the role list")
        print(f"\nDone. Give roles to people in the app: https://chat.joinvof.com/server/{sid}")
    finally:
        vof.call("POST", "/auth/session/logout")


if __name__ == "__main__":
    main()
