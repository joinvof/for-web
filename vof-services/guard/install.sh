#!/usr/bin/env bash
# Install or update VOF Guard on the VOF droplet.
#
#   curl -fsSLo /tmp/vof-guard-install.sh https://raw.githubusercontent.com/joinvof/for-web/vof/vof-services/guard/install.sh
#   bash /tmp/vof-guard-install.sh
#
# (Download first, then run. Piping into bash would let docker eat the script.)
# Safe to run again: it backs up files first and skips steps already done.
set -euo pipefail

STOAT_DIR="${STOAT_DIR:-/root/stoat}"
SERVER_ID="${VOF_SERVER_ID:-01MA15BH5YSRENYH3VDMBNZ1YG}"
BRANCH="${VOF_BRANCH:-vof}"
STAMP="$(date +%Y%m%d-%H%M%S)"

cd "$STOAT_DIR"
echo "== VOF Guard install in $STOAT_DIR (branch $BRANCH)"

# 1. Find the role ids in the MarkZ server ------------------------------------
echo "== Reading roles of server $SERVER_ID"
ROLES_JSON="$(docker compose exec -T database mongosh revolt --quiet --eval "
  const s = db.servers.findOne({ _id: '$SERVER_ID' }, { roles: 1 });
  print(JSON.stringify(s && s.roles ? Object.entries(s.roles).map(([id, r]) => ({ id, name: r.name })) : []));
")"
echo "$ROLES_JSON" | python3 -c '
import json, sys
roles = json.load(sys.stdin)
for r in roles:
    print("   ", r["id"], r["name"])
' || true

STAFF_ROLE_IDS="$(echo "$ROLES_JSON" | python3 -c '
import json, re, sys
roles = json.load(sys.stdin)
print(",".join(r["id"] for r in roles if re.search(r"admin|mod|owner|staff|host", r["name"], re.I)))
')"
VERIFIED_ROLE_ID="$(echo "$ROLES_JSON" | python3 -c '
import json, re, sys
roles = [r for r in json.load(sys.stdin) if re.fullmatch(r"\W*verified\W*", r["name"], re.I)]
print(roles[0]["id"] if roles else "")
')"

echo "   Staff roles:   ${STAFF_ROLE_IDS:-(none found)}"
echo "   Verified role: ${VERIFIED_ROLE_ID:-(none found yet, only staff can post links)}"

# 2. Settings file ------------------------------------------------------------
# Keep settings other installers added (the Telegram migration bot's name list).
OLD_RESERVED_NAMES_URL="$(grep -s '^RESERVED_NAMES_URL=' vof-guard.env | cut -d= -f2- || true)"
OLD_AUTO_JOIN_INVITE="$(grep -s '^AUTO_JOIN_INVITE=' vof-guard.env | cut -d= -f2- || true)"
OLD_UPLOAD_CHANNEL_IDS="$(grep -s '^UPLOAD_CHANNEL_IDS=' vof-guard.env | cut -d= -f2- || true)"
OLD_STATUS_BOT_TOKEN="$(grep -s '^STATUS_BOT_TOKEN=' vof-guard.env | cut -d= -f2- || true)"
cat > vof-guard.env <<EOF
VOF_SERVER_ID=$SERVER_ID
STAFF_ROLE_IDS=$STAFF_ROLE_IDS
VERIFIED_ROLE_ID=$VERIFIED_ROLE_ID
RETENTION_DAYS=90
ALLOWED_LINK_DOMAINS=joinvof.com
# Extra reserved names, comma separated (e.g. names of your mods)
RESERVED_CONTAINS=
RESERVED_WORDS=
# Set any of these to false to switch a rule off
ENFORCE_NAMES=true
ENFORCE_LINKS=true
ENFORCE_UPLOADS=true
ENFORCE_FRIEND_REQUESTS=true
ENFORCE_MASQUERADE=true
ENFORCE_BOTS=true
ENFORCE_AVATARS=true
ENFORCE_ONE_USE_INVITES=true
# Names that belong to members who moved from Telegram (set by the migration bot)
RESERVED_NAMES_URL=$OLD_RESERVED_NAMES_URL
# Server invite that new members are joined with at sign-up (set by auto-join.sh)
AUTO_JOIN_INVITE=$OLD_AUTO_JOIN_INVITE
# Channels where non-Verified members may attach files (set by tools/vof-testers.py)
UPLOAD_CHANNEL_IDS=$OLD_UPLOAD_CHANNEL_IDS
# Bot that removes offensive statuses for moderators (set by mod-status.sh). Secret!
STATUS_BOT_TOKEN=$OLD_STATUS_BOT_TOKEN
EOF
echo "== Wrote vof-guard.env"

# 3. Add the service with a compose override file -----------------------------
if [ -f compose.override.yml ] && ! grep -q "vof-guard" compose.override.yml; then
  echo "!! compose.override.yml already exists with other content. Stopping so nothing is lost."
  exit 1
fi
cat > compose.override.yml <<EOF
services:
  vof-guard:
    build: https://github.com/joinvof/for-web.git#$BRANCH:vof-services/guard
    restart: always
    env_file: vof-guard.env
    environment:
      UPSTREAM: http://api:14702
      LOG_DIR: /data/logs
    volumes:
      - ./data/vof-guard:/data
    depends_on:
      - api
EOF
echo "== Wrote compose.override.yml"

# 4. Route the guarded API calls through it in Caddy ---------------------------
if grep -q "vof-guard" Caddyfile; then
  echo "== Caddyfile already routes to vof-guard"
else
  cp Caddyfile "Caddyfile.bak-$STAMP"
  python3 - <<'PY'
import re
p = "Caddyfile"
s = open(p).read()
block = '''	# VOF Guard: name, link, upload and friend-request rules + login records
	@vofguard {
		method POST PUT PATCH
		path_regexp ^/api/(auth/account/create|auth/session/login|onboard/complete|users/[^/]+|users/@me/username|users/friend|users/[^/]+/friend|servers/[^/]+/members/[^/]+|channels/[^/]+/messages(/[^/]+)?|bots/create)$
	}
	route @vofguard {
		uri strip_prefix /api
		reverse_proxy http://vof-guard:8080 {
			header_down Location "^/" "/api/"
		}
	}

'''
m = re.search(r"^[ \t]*route /api\* \{", s, re.M)
if not m:
    raise SystemExit("!! Could not find 'route /api* {' in Caddyfile")
s = s[: m.start()] + block + s[m.start():]
open(p, "w").write(s)
PY
  echo "== Caddyfile updated (backup Caddyfile.bak-$STAMP)"
fi

# 5. Build, start, reload -----------------------------------------------------
mkdir -p data/vof-guard
docker compose up -d --build vof-guard
sleep 3
docker compose exec -T caddy caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile
echo "== Caddy reloaded"

sleep 2
docker compose logs --tail 5 vof-guard
echo
echo "== Done. Check: the chat still loads, and a test member can't set the display name 'MarkZ'."
echo "   Undo: cp Caddyfile.bak-$STAMP Caddyfile && docker compose exec caddy caddy reload --config /etc/caddy/Caddyfile && docker compose stop vof-guard"
