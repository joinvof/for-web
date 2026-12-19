#!/usr/bin/env bash
# Install or update VOF Reader (instant read popup for article links) on the
# VOF droplet.
#
#   curl -fsSLo /tmp/vof-reader-install.sh https://raw.githubusercontent.com/joinvof/for-web/vof/vof-services/reader/install.sh
#   bash /tmp/vof-reader-install.sh
#
# Safe to run again: it rebuilds the service from the latest code and leaves
# compose.override.yml and the Caddyfile alone once they are set up.
# It needs no secrets: members are checked with their own session token.
set -euo pipefail

STOAT_DIR="${STOAT_DIR:-/root/stoat}"
BRANCH="${VOF_BRANCH:-vof}"
STAMP="$(date +%Y%m%d-%H%M%S)"
cd "$STOAT_DIR"
echo "== VOF Reader install in $STOAT_DIR (branch $BRANCH)"

# 1. Add the service to compose.override.yml ----------------------------------
if grep -q "vof-reader:" compose.override.yml 2>/dev/null; then
  echo "== compose.override.yml already has vof-reader"
else
  if [ -f compose.override.yml ]; then
    cp compose.override.yml "compose.override.yml.bak-$STAMP"
    head -1 compose.override.yml | grep -q "^services:" || { echo "!! compose.override.yml doesn't start with 'services:'. Stopping so nothing breaks."; exit 1; }
  else
    echo "services:" > compose.override.yml
  fi
  cat >> compose.override.yml <<EOF
  vof-reader:
    build: https://github.com/joinvof/for-web.git#$BRANCH:vof-services/reader
    restart: always
    environment:
      API_URL: http://api:14702
      CACHE_MINUTES: "30"
      RATE_PER_MINUTE: "30"
      RATE_PER_HOUR: "300"
    read_only: true
    mem_limit: 512m
    depends_on:
      - api
EOF
  if ! docker compose config -q; then
    echo "!! The compose file didn't check out; putting the old one back."
    [ -f "compose.override.yml.bak-$STAMP" ] && cp "compose.override.yml.bak-$STAMP" compose.override.yml
    exit 1
  fi
  echo "== Added vof-reader to compose.override.yml"
fi

# 2. Build and start ------------------------------------------------------------
docker compose build --no-cache vof-reader
docker compose up -d vof-reader
sleep 3
docker compose exec -T vof-reader wget -qO- http://127.0.0.1:8080/vof-reader/health && echo

# 3. Route /vof-reader/* to it in Caddy -----------------------------------------
if grep -q "vof-reader" Caddyfile; then
  echo "== Caddyfile already routes to vof-reader"
else
  cp Caddyfile "Caddyfile.bak-$STAMP"
  python3 - <<'PY'
import re
p = "Caddyfile"
s = open(p).read()
block = '''	# VOF Reader: instant read popup for article links
	route /vof-reader/* {
		reverse_proxy http://vof-reader:8080
	}

'''
m = re.search(r"^[ \t]*route /api\* \{", s, re.M)
if not m:
    raise SystemExit("!! Could not find 'route /api* {' in Caddyfile")
s = s[: m.start()] + block + s[m.start():]
open(p, "w").write(s)
PY
  echo "== Caddyfile updated (backup Caddyfile.bak-$STAMP)"
  docker compose exec -T caddy caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile
  echo "== Caddy reloaded"
fi

echo
echo "== Check from outside (should say signed_out, which means it's reachable):"
curl -s "https://${VOF_HOST:-chat.joinvof.com}/vof-reader/article?url=https://www.bbc.co.uk/news" || true
echo
echo
echo "== Done. Logs: docker compose logs -f vof-reader"
echo "   Update later: bash /tmp/vof-reader-install.sh"
echo "   Undo: docker compose stop vof-reader (the app falls back to the normal link warning)"
