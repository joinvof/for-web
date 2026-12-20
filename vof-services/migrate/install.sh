#!/usr/bin/env bash
# Install or update the VOF Telegram move bot on the VOF droplet.
#
#   curl -fsSLo /tmp/vof-migrate-install.sh https://raw.githubusercontent.com/joinvof/for-web/vof/vof-services/migrate/install.sh
#   bash /tmp/vof-migrate-install.sh
#
# Safe to run again. It asks for the two bot tokens only the first time (typed
# hidden, saved in /root/stoat/vof-migrate.env, readable by root only). It also
# updates VOF Guard, which makes every invite code work once and protects the
# names of members who moved over.
set -euo pipefail

STOAT_DIR="${STOAT_DIR:-/root/stoat}"
BRANCH="${VOF_BRANCH:-vof}"
STAMP="$(date +%Y%m%d-%H%M%S)"
cd "$STOAT_DIR"
echo "== VOF Telegram move bot install in $STOAT_DIR (branch $BRANCH)"

# 1. Settings and secrets -----------------------------------------------------
if [ ! -f vof-migrate.env ] || [ "${1:-}" = "--reconfigure" ]; then
  echo
  echo "Paste each value and press Enter. Nothing shows while you paste; that's normal."
  read -rsp "  Telegram bot token (from @BotFather, looks like 123456:ABC...): " TG_TOKEN; echo
  [ -n "$TG_TOKEN" ] || { echo "!! The Telegram token is required."; exit 1; }
  read -rsp "  VOF bot token (VOF: Settings > My Bots > VOF Verify > token): " VOF_TOKEN; echo
  [ -n "$VOF_TOKEN" ] || { echo "!! The VOF bot token is required."; exit 1; }
  read -rp  "  Staff-only channel in the MarkZ server on VOF for alerts (Enter = the bot messages you on Telegram): " ALERT; echo
  # od reads a fixed amount. ("tr </dev/urandom | head" gets SIGPIPE, which
  # pipefail + set -e turn into a silent exit.)
  SETUP_CODE="$(od -An -N6 -tx1 /dev/urandom | tr -d ' \n' | tr 'a-f' 'A-F')"
  [ -f vof-migrate.env ] && cp vof-migrate.env "vof-migrate.env.bak-$STAMP"
  umask 077
  cat > vof-migrate.env <<EOF
TG_BOT_TOKEN=$TG_TOKEN
VOF_BOT_TOKEN=$VOF_TOKEN
# Send "/vofsetup $SETUP_CODE" in the MarkZ Telegram group once to connect it
SETUP_CODE=$SETUP_CODE
# Telegram user ids that can always use the admin commands (comma separated)
TG_OWNER_IDS=

VOF_SERVER_ID=${VOF_SERVER_ID:-01MA15BH5YSRENYH3VDMBNZ1YG}
ADMIN_ROLE_ID=01MA27RV2EGRNG4N75F9NPT0BM
MOD_ROLE_ID=01MA27XQCTNR21XF4FNG9XNQVH
OG_ROLE_NAME=Telegram OG
# auto = Telegram admins get VOF Admin/Moderator; alert = only tell staff; off
STAFF_ROLES=auto
# Telegram ids to force a role (otherwise: group owner and admins who can add admins = Admin, other admins = Moderator)
STAFF_ADMIN_TG_IDS=
STAFF_MOD_TG_IDS=
ALERT_CHANNEL=$ALERT
INVITE_CHANNEL=Community Lounge

# Waves start closed; change with /wave in a private chat with the bot
START_WAVE=closed
MAX_CODES_PER_HOUR=300
CODE_TTL_DAYS=7
COUNTER_MINUTES=10
MONGO_URL=mongodb://database
EOF
  chmod 600 vof-migrate.env
  echo "== Saved vof-migrate.env (root only)"
else
  echo "== Using existing vof-migrate.env (run with --reconfigure to enter tokens again)"
fi
SETUP_CODE="$(grep '^SETUP_CODE=' vof-migrate.env | cut -d= -f2-)"

# 2. Add the service to compose.override.yml ----------------------------------
if grep -q "vof-migrate:" compose.override.yml 2>/dev/null; then
  echo "== compose.override.yml already has vof-migrate"
else
  if [ -f compose.override.yml ]; then
    cp compose.override.yml "compose.override.yml.bak-$STAMP"
    head -1 compose.override.yml | grep -q "^services:" || { echo "!! compose.override.yml doesn't start with 'services:'. Stopping so nothing breaks."; exit 1; }
  else
    echo "services:" > compose.override.yml
  fi
  cat >> compose.override.yml <<EOF
  vof-migrate:
    build:
      context: https://github.com/joinvof/for-web.git#$BRANCH:vof-services
      dockerfile: migrate/Dockerfile
    restart: always
    env_file: vof-migrate.env
    depends_on:
      - database
EOF
  if ! docker compose config -q; then
    echo "!! The compose file didn't check out; putting the old one back."
    cp "compose.override.yml.bak-$STAMP" compose.override.yml
    exit 1
  fi
  echo "== Added vof-migrate to compose.override.yml (backup compose.override.yml.bak-$STAMP)"
fi

# 3. VOF Guard: one-use invites and member names ------------------------------
if [ -f vof-guard.env ]; then
  cp vof-guard.env "vof-guard.env.bak-$STAMP"
  sed -i '/^RESERVED_NAMES_URL=/d; /^ENFORCE_ONE_USE_INVITES=/d' vof-guard.env
  printf 'ENFORCE_ONE_USE_INVITES=true\nRESERVED_NAMES_URL=http://vof-migrate:8090/reserved-names\n' >> vof-guard.env
  echo "== Updating VOF Guard (one account per invite code, protected member names)"
  docker compose build --no-cache vof-guard
  docker compose up -d vof-guard
else
  echo "!! VOF Guard isn't installed here. Install it first: invite codes are only one-use with the guard."
  exit 1
fi

# 4. Build and check ----------------------------------------------------------
docker compose build --no-cache vof-migrate
echo
echo "== Checking Telegram, the database and VOF"
docker compose run --rm --no-deps vof-migrate node migrate/main.mjs --check || {
  echo
  echo "!! Fix the lines marked !! above, then run this script again (your tokens are kept)."
  echo "   To type the tokens again: bash /tmp/vof-migrate-install.sh --reconfigure"
  exit 1
}

echo
read -rp "Start the bot now? (Nobody can get a code until you open a wave.) [y/N] " GO
if [[ "$GO" =~ ^[Yy] ]]; then
  docker compose up -d vof-migrate
  sleep 5
  docker compose logs --tail 10 vof-migrate
  echo
  echo "== Running. Next, in Telegram:"
  echo "   1. Add the bot to the MarkZ group as an admin (Pin messages + Delete messages)."
  echo "   2. In the group, send:   /vofsetup $SETUP_CODE"
  echo "      (the bot deletes that message and makes you its owner)"
  echo "   3. Open a private chat with the bot and send /help"
else
  echo "== Not started. When ready: cd $STOAT_DIR && docker compose up -d vof-migrate"
fi
echo "   Logs: docker compose logs -f vof-migrate     Stop: docker compose stop vof-migrate"
echo "   Update later: bash /tmp/vof-migrate-install.sh   (keeps your tokens)"
