#!/usr/bin/env bash
# Install or update VOF Invites ("Invite a friend") on the VOF droplet.
#
#   curl -fsSLo /tmp/vof-invites-install.sh https://raw.githubusercontent.com/joinvof/for-web/vof/vof-services/invites/install.sh
#   bash /tmp/vof-invites-install.sh
#
# Safe to run again: it rebuilds from the latest code and keeps your settings.
# It needs no secrets. On the first install invites are SWITCHED OFF; a platform
# admin turns them on in the app. It also makes sure VOF Guard lets each code
# work once, and rebuilds the guard.
set -euo pipefail

STOAT_DIR="${STOAT_DIR:-/root/stoat}"
BRANCH="${VOF_BRANCH:-vof}"
STAMP="$(date +%Y%m%d-%H%M%S)"
cd "$STOAT_DIR"
echo "== VOF Invites install in $STOAT_DIR (branch $BRANCH)"

# 0. New friends need the guard (one-use codes) and auto-join (MarkZ server) ---
if [ ! -f vof-guard.env ]; then
  echo "!! VOF Guard isn't installed here. Install it first: codes are only one-use with the guard."
  exit 1
fi
setting() { sed -n "s/^$1=//p" vof-guard.env | tail -n 1; }
if [ -z "$(setting AUTO_JOIN_INVITE)" ]; then
  echo "!! Auto-join is off, so invited friends would land in an empty app."
  echo "   Run vof-services/guard/auto-join.sh first, then this script again."
  exit 1
fi
STAFF_ROLE_IDS="$(setting STAFF_ROLE_IDS)"
if [ -z "$STAFF_ROLE_IDS" ]; then
  echo "!! STAFF_ROLE_IDS is empty in vof-guard.env, so moderators would have a limit. Fix that first."
  exit 1
fi

# 1. Settings -------------------------------------------------------------------
if [ -f vof-invites.env ]; then
  echo "== Keeping your settings in vof-invites.env"
else
  cat > vof-invites.env <<EOF
# After changing anything here: docker compose up -d vof-invites
# (The Help page mentions 3 invites, 48 hours and 24 hours; update it to match.)

# How many friends a member can bring in, in total
INVITES_PER_MEMBER=3
# How long a link works
LINK_HOURS=48
# How long a new member waits before inviting
WAIT_HOURS=24
# Members with this role don't wait
NO_WAIT_ROLE_NAME=Telegram OG

VOF_SERVER_ID=$(setting VOF_SERVER_ID)
# No limit and no wait: moderators and admins
STAFF_ROLE_IDS=$STAFF_ROLE_IDS
# Can stop one member's invites (platform admins always can)
ADMIN_ROLE_IDS=01MA27RV2EGRNG4N75F9NPT0BM
EOF
  echo "== Wrote vof-invites.env"
fi

# 2. Add the service to compose.override.yml ------------------------------------
if grep -q "vof-invites:" compose.override.yml 2>/dev/null; then
  echo "== compose.override.yml already has vof-invites"
else
  head -1 compose.override.yml | grep -q "^services:" || { echo "!! compose.override.yml doesn't start with 'services:'. Stopping so nothing breaks."; exit 1; }
  cp compose.override.yml "compose.override.yml.bak-$STAMP"
  cat >> compose.override.yml <<EOF
  vof-invites:
    build:
      context: https://github.com/joinvof/for-web.git#$BRANCH:vof-services
      dockerfile: invites/Dockerfile
    restart: always
    env_file: vof-invites.env
    environment:
      API_URL: http://api:14702
      MONGO_URL: mongodb://database
    read_only: true
    mem_limit: 256m
    depends_on:
      - api
      - database
EOF
  if ! docker compose config -q; then
    echo "!! The compose file didn't check out; putting the old one back."
    cp "compose.override.yml.bak-$STAMP" compose.override.yml
    exit 1
  fi
  echo "== Added vof-invites to compose.override.yml (backup compose.override.yml.bak-$STAMP)"
fi

# 3. Build and check ------------------------------------------------------------
docker compose build --no-cache vof-invites
docker compose run --rm --no-deps -T vof-invites node invites/main.mjs --check </dev/null

# 4. VOF Guard: each code works once --------------------------------------------
ONE_USE="$(setting ENFORCE_ONE_USE_INVITES)"
if [[ "$ONE_USE" =~ ^(0|false|no|off)$ ]]; then
  cp -p vof-guard.env "vof-guard.env.bak-$STAMP"
  sed -i 's/^ENFORCE_ONE_USE_INVITES=.*/ENFORCE_ONE_USE_INVITES=true/' vof-guard.env
  echo "== One-use codes were OFF in VOF Guard; switched on"
else
  echo "== One-use codes are on in VOF Guard"
fi
docker compose build --no-cache vof-guard
docker compose up -d vof-guard vof-invites
sleep 3

# 5. Route /vof-invites/* to it in Caddy ------------------------------------------
if grep -q "vof-invites" Caddyfile; then
  echo "== Caddyfile already routes to vof-invites"
else
  cp Caddyfile "Caddyfile.bak-$STAMP"
  python3 - <<'PY'
import re
p = "Caddyfile"
s = open(p).read()
block = '''	# VOF Invites: "Invite a friend" links
	route /vof-invites/* {
		reverse_proxy http://vof-invites:8080
	}

'''
m = re.search(r"^[ \t]*route /api\* \{", s, re.M)
if not m:
    raise SystemExit("!! Could not find 'route /api* {' in Caddyfile")
s = s[: m.start()] + block + s[m.start():]
open(p, "w").write(s)
PY
  echo "== Caddyfile updated (backup Caddyfile.bak-$STAMP)"
  docker compose exec -T caddy caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile </dev/null
  echo "== Caddy reloaded"
fi

docker compose logs --tail 5 vof-invites
echo
echo "== Check from outside (should say \"ok\":true):"
curl -s "https://${VOF_HOST:-chat.joinvof.com}/vof-invites/status" || true
echo
echo
echo "== Done. To switch invites on: open VOF, click the person-with-a-plus button above"
echo "   Settings, then \"Switch on invites\". Only platform admins see it until then."
echo "   Logs: docker compose logs -f vof-invites     Update later: run this script again"
