#!/usr/bin/env bash
# Install or update MarkZ Intel (Intel Feed, Dinar Guru Roundup, Precious Metals,
# live stream alerts) on the VOF droplet.
#
#   curl -fsSLo /tmp/vof-intel-install.sh https://raw.githubusercontent.com/joinvof/for-web/vof/vof-services/intel/install.sh
#   bash /tmp/vof-intel-install.sh
#
# Safe to run again. It asks for the bot token and API keys only the first time
# (they are typed hidden and saved in /root/stoat/vof-intel.env, readable by root only).
# It checks everything and shows a sample before it starts posting.
set -euo pipefail

STOAT_DIR="${STOAT_DIR:-/root/stoat}"
BRANCH="${VOF_BRANCH:-vof}"
STAMP="$(date +%Y%m%d-%H%M%S)"
cd "$STOAT_DIR"
echo "== MarkZ Intel install in $STOAT_DIR (branch $BRANCH)"

# 1. Settings and secrets -----------------------------------------------------
if [ ! -f vof-intel.env ] || [ "${1:-}" = "--reconfigure" ]; then
  echo
  echo "Paste each value and press Enter. Nothing shows while you paste; that's normal."
  read -rsp "  VOF bot token (VOF: Settings > My Bots > the bot > token): " TOKEN; echo
  [ -n "$TOKEN" ] || { echo "!! A bot token is required."; exit 1; }
  read -rsp "  metals.dev API key (from the old bot's .env, METALS_API_KEY; Enter to skip): " METALS; echo
  read -rsp "  NewsAPI key (NEWSAPI_KEY; Enter to skip): " NEWSAPI; echo
  read -rsp "  GNews key (GNEWS_KEY; Enter to skip): " GNEWS; echo
  read -rsp "  YouTube Data API key (YOUTUBE_API_KEY; Enter to skip, the page check works without it): " YTKEY; echo
  [ -f vof-intel.env ] && cp vof-intel.env "vof-intel.env.bak-$STAMP"
  umask 077
  cat > vof-intel.env <<EOF
VOF_BOT_TOKEN=$TOKEN
VOF_SERVER_ID=${VOF_SERVER_ID:-01MA15BH5YSRENYH3VDMBNZ1YG}
METALS_API_KEY=$METALS
NEWSAPI_KEY=$NEWSAPI
GNEWS_KEY=$GNEWS
YOUTUBE_API_KEY=$YTKEY
YT_API_ENABLED=$([ -n "$YTKEY" ] && echo true || echo false)

# Where things post (channel names in the MarkZ server; emoji don't matter)
INTEL_CHANNEL=MarkZ Intel Feed
GURU_CHANNEL=Dinar Guru Roundup
METALS_CHANNEL=Precious Metals
COFFEE_CHANNEL=Coffee with MarkZ
EVENING_NEWS_CHANNEL=Evening News with MarkZ
WHISKEY_WISDOM_CHANNEL=Whiskey and Wisdom
ANNOUNCEMENTS_CHANNEL=Announcements
# A staff-only channel for "something broke" notes (leave empty for none)
ALERT_CHANNEL=

# Timing (same as the Telegram bot)
FETCH_INTERVAL_MINUTES=15
MAX_ARTICLES_PER_BATCH=8
GURU_INTERVAL_MINUTES=45
METALS_POST_TIME=09:00
STREAM_CHECK_INTERVAL=120
# true = live alerts notify everyone in the show's channel (bot role needs Mention Everyone)
STREAM_MENTION_EVERYONE=false

# Switch any part off with false
NEWS_ENABLED=true
GURU_ENABLED=true
METALS_ENABLED=true
STREAM_CHECK_ENABLED=true
COMMANDS_ENABLED=true
PROMOS_ENABLED=true
EOF
  chmod 600 vof-intel.env
  echo "== Saved vof-intel.env (root only)"
else
  echo "== Using existing vof-intel.env (run with --reconfigure to enter keys again)"
fi

# 2. Add the service to compose.override.yml ----------------------------------
if grep -q "vof-intel:" compose.override.yml 2>/dev/null; then
  echo "== compose.override.yml already has vof-intel"
else
  if [ -f compose.override.yml ]; then
    cp compose.override.yml "compose.override.yml.bak-$STAMP"
    head -1 compose.override.yml | grep -q "^services:" || { echo "!! compose.override.yml doesn't start with 'services:'. Stopping so nothing breaks."; exit 1; }
  else
    echo "services:" > compose.override.yml
  fi
  cat >> compose.override.yml <<EOF
  vof-intel:
    build:
      context: https://github.com/joinvof/for-web.git#$BRANCH:vof-services
      dockerfile: intel/Dockerfile
    restart: always
    env_file: vof-intel.env
    volumes:
      - ./data/vof-intel:/data
EOF
  if ! docker compose config -q; then
    echo "!! The compose file didn't check out; putting the old one back."
    cp "compose.override.yml.bak-$STAMP" compose.override.yml
    exit 1
  fi
  echo "== Added vof-intel to compose.override.yml (backup compose.override.yml.bak-$STAMP)"
fi

# 3. Build and check before posting anything ----------------------------------
mkdir -p data/vof-intel
docker compose build --no-cache vof-intel
echo
echo "== Checking the bot and its channels"
docker compose run --rm vof-intel node intel/main.mjs --check
echo
echo "== Sample Intel Feed run (dry run: nothing is posted)"
docker compose run --rm vof-intel node intel/main.mjs --once news --dry-run | tail -40
echo
echo "== Live streams right now"
docker compose run --rm vof-intel node intel/main.mjs --streamtest

echo
read -rp "Start posting to VOF now? [y/N] " GO
if [[ "$GO" =~ ^[Yy] ]]; then
  docker compose up -d vof-intel
  sleep 5
  docker compose logs --tail 10 vof-intel
  echo "== Running. First Intel Feed run in 1 minute. Logs: docker compose logs -f vof-intel"
else
  echo "== Not started. When ready: cd $STOAT_DIR && docker compose up -d vof-intel"
fi
echo "   Stop: docker compose stop vof-intel"
echo "   Update later: bash /tmp/vof-intel-install.sh   (keeps your keys)"
