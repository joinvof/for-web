# MarkZ VOF server: The Original MarkZ role

`roles.txt` holds MarkZ's own role, "👑 The Original MarkZ": a gold gradient name,
shown as its own group at the top of the member list, a gold crown badge
(`art/markz-crown-256.png`) beside his name, and full staff powers.

## Run on the droplet

```sh
cd /root   # the download unpacks into tools/, so run it from /root
# Get this folder and the updated roles script (use the merge commit SHA)
curl -sL https://codeload.github.com/joinvof/for-web/tar.gz/<SHA> \
  | tar xz --strip-components=1 --wildcards '*/tools/*'
cd /root/tools

VOF_SERVER_ID=01MA15BH5YSRENYH3VDMBNZ1YG python3 vof-roles.py servers/markz/roles.txt --top
```

Then let VOF Guard treat the role as staff, so only MarkZ can use the name "MarkZ"
and his links, pictures and name aren't blocked:

```sh
cd /root/stoat
RID=$(docker compose exec -T database mongosh revolt --quiet --eval "
  const s = db.servers.findOne({ _id: '01MA15BH5YSRENYH3VDMBNZ1YG' }, { roles: 1 });
  const hit = Object.entries(s.roles).find(([, r]) => r.name.includes('Original MarkZ'));
  print(hit ? hit[0] : '');")
if [ -z "$RID" ]; then echo "Role not found: run vof-roles.py first"
elif ! grep -q "$RID" vof-guard.env; then sed -i "s/^STAFF_ROLE_IDS=.*/&,$RID/" vof-guard.env; fi
grep STAFF_ROLE_IDS vof-guard.env
docker compose up -d --force-recreate vof-guard
```

When MarkZ joins: give him "👑 The Original MarkZ" and ADMIN (ADMIN is the role
that can post in the read-only channels).

# Testers: private bug report channel

`tools/vof-testers.py` makes the "Tester" role and the private "🐞 Bug Reports" channel
(Tester, MODERATOR and ADMIN only), pins a how-to there, gives Tester to MileHigh Trish
and MHT after you confirm each account, and lets that one channel take screenshots from
members who aren't Verified. Safe to run again.

```sh
cd /root
curl -fsSL https://codeload.github.com/joinvof/for-web/tar.gz/refs/heads/vof \
  | tar xz --strip-components=1 --wildcards '*/tools/*'
python3 tools/vof-testers.py
```

More testers later: give them the role in the app, or run it with
`VOF_TESTERS="Name One,Name Two"` in front of `python3`.
