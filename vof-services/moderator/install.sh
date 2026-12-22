#!/usr/bin/env bash
# Install or update the VOF moderation bot on the VOF droplet.
#
#   curl -fsSLo /tmp/vof-moderator-install.sh https://raw.githubusercontent.com/joinvof/for-web/vof/vof-services/moderator/install.sh
#   bash /tmp/vof-moderator-install.sh
#
# Safe to run again (also after a dropped connection). It asks for the bot token and
# your VOF login only the first time. The token is typed hidden and saved in
# /root/stoat/vof-moderator.env, readable by root only. Your login is never saved.
set -euo pipefail

STOAT_DIR="${STOAT_DIR:-/root/stoat}"
BRANCH="${VOF_BRANCH:-vof}"
STAMP="$(date +%Y%m%d-%H%M%S)"
cd "$STOAT_DIR"
echo "== VOF moderation bot install in $STOAT_DIR (branch $BRANCH)"

# 1. Settings -----------------------------------------------------------------
if [ ! -f vof-moderator.env ] || [ "${1:-}" = "--reconfigure" ]; then
  echo
  echo "Paste the token and press Enter. Nothing shows while you paste; that's normal."
  read -rsp "  VOF Guard bot token (VOF: Settings > My Bots > VOF Guard > token): " TOKEN; echo
  [ -n "$TOKEN" ] || { echo "!! The bot token is required."; exit 1; }
  [ -f vof-moderator.env ] && cp -p vof-moderator.env "vof-moderator.env.bak-$STAMP"
  (umask 077; cat > vof-moderator.env <<EOF
VOF_BOT_TOKEN=$TOKEN
VOF_SERVER_ID=${VOF_SERVER_ID:-01MA15BH5YSRENYH3VDMBNZ1YG}
ALERT_CHANNEL=🛡 Staff Alerts
WELCOME_CHANNEL=Community Lounge
RULES_CHANNEL=Rules

# false = watch only: alerts staff, deletes and mutes nothing
ENFORCE=true

# Too many messages: this many within this many seconds
FLOOD_MESSAGES=10
FLOOD_SECONDS=20
FLOOD_CLEAN_SECONDS=120
# The same message (25+ letters) this many times within this many minutes
REPEAT_MESSAGES=3
REPEAT_MINUTES=10
# Tighter limits for a member's first hours, unless they hold a trusted role
NEW_MEMBER_HOURS=24
NEW_FLOOD_MESSAGES=5
NEW_FLOOD_SECONDS=10
NEW_MAX_MENTIONS=5
TRUSTED_ROLES=Verified,Telegram OG
# Mute length in minutes for the 1st, 2nd and 3rd time within a week
MUTE_MINUTES=10,60,1440
EOF
  )
  chmod 600 vof-moderator.env
  echo "== Saved vof-moderator.env (root only)"
else
  echo "== Using existing vof-moderator.env (run with --reconfigure to enter the token again)"
fi

# 2. Add the service to compose.override.yml ----------------------------------
if grep -q "vof-moderator:" compose.override.yml 2>/dev/null; then
  echo "== compose.override.yml already has vof-moderator"
else
  if [ -f compose.override.yml ]; then
    head -1 compose.override.yml | grep -q "^services:" || { echo "!! compose.override.yml doesn't start with 'services:'. Stopping so nothing breaks."; exit 1; }
  else
    echo "services:" > compose.override.yml
  fi
  cp compose.override.yml "compose.override.yml.bak-$STAMP"
  # Make sure the file ends in a newline before adding to it
  [ -z "$(tail -c 1 compose.override.yml)" ] || echo >> compose.override.yml
  cat >> compose.override.yml <<EOF
  vof-moderator:
    build:
      context: https://github.com/joinvof/for-web.git#$BRANCH:vof-services
      dockerfile: moderator/Dockerfile
    restart: always
    env_file: vof-moderator.env
    volumes:
      - ./data/vof-moderator:/data
EOF
  if ! docker compose config -q; then
    echo "!! The compose file didn't check out; putting the old one back."
    cp "compose.override.yml.bak-$STAMP" compose.override.yml
    exit 1
  fi
  echo "== Added vof-moderator to compose.override.yml (backup compose.override.yml.bak-$STAMP)"
fi

# 3. Build --------------------------------------------------------------------
mkdir -p data/vof-moderator
docker compose build --no-cache vof-moderator

# 4. The bot's place in the server --------------------------------------------
echo
echo "== Checking the bot in the MarkZ server"
if ! docker compose run --rm vof-moderator node moderator/main.mjs --check; then
  echo
  echo "== Setting up what's missing. Log in with your own VOF account:"
  curl -fsSLo /tmp/vof-moderator-setup.py "https://raw.githubusercontent.com/joinvof/for-web/$BRANCH/vof-services/moderator/setup-bot.py"
  python3 /tmp/vof-moderator-setup.py
  echo
  docker compose run --rm vof-moderator node moderator/main.mjs --check || {
    echo
    echo "!! Fix the lines marked !! above, then run this script again (your token is kept)."
    exit 1
  }
fi

# 5. Start --------------------------------------------------------------------
echo
read -rp "Start the moderation bot now? [y/N] " GO
if [[ "$GO" =~ ^[Yy] ]]; then
  docker compose up -d vof-moderator
  sleep 5
  docker compose logs --tail 10 vof-moderator
  echo "== Running. In VOF, send /modhelp in any channel to see the staff commands."
else
  echo "== Not started. When ready: cd $STOAT_DIR && docker compose up -d vof-moderator"
fi
echo "   Logs: docker compose logs -f vof-moderator     Stop: docker compose stop vof-moderator"
echo "   Update later: bash /tmp/vof-moderator-install.sh   (keeps your token and settings)"
