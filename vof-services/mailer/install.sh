#!/usr/bin/env bash
# Install or update VOF Mailer (VOF branding on account emails) on the VOF
# droplet.
#
#   curl -fsSLo /tmp/vof-mailer-install.sh https://raw.githubusercontent.com/joinvof/for-web/vof/vof-services/mailer/install.sh
#   bash /tmp/vof-mailer-install.sh you@example.com
#
# It first sends one sample of each email to the address you give. The chat
# server is only switched over once those samples have gone out.
# Safe to run again: it rebuilds the service and leaves settings already in
# place alone.
set -euo pipefail

STOAT_DIR="${STOAT_DIR:-/root/stoat}"
BRANCH="${VOF_BRANCH:-vof}"
APP_URL="${APP_URL:-https://chat.joinvof.com}"
STAMP="$(date +%Y%m%d-%H%M%S)"
SAMPLE_TO="${1:-}"
if [[ "$SAMPLE_TO" != *@*.* ]]; then
  echo "Add the address the samples should go to, like this:"
  echo "   bash $0 you@example.com"
  exit 1
fi

cd "$STOAT_DIR"
echo "== VOF Mailer install in $STOAT_DIR (branch $BRANCH)"

# 1. Read the current mail settings -------------------------------------------
# Prints one value from [api.smtp] in Revolt.toml.
smtp_setting() {
  python3 - "$1" <<'PY'
import sys, tomllib
smtp = tomllib.load(open("Revolt.toml", "rb")).get("api", {}).get("smtp", {})
value = smtp.get(sys.argv[1], "")
print(str(value).lower() if isinstance(value, bool) else value)
PY
}
HOST="$(smtp_setting host)"
[ -n "$HOST" ] || { echo "!! No mail host under [api.smtp] in Revolt.toml. Nothing changed."; exit 1; }

# 2. Add the service to compose.override.yml ----------------------------------
if grep -q "vof-mailer:" compose.override.yml 2>/dev/null; then
  echo "== compose.override.yml already has vof-mailer"
else
  if [ "$HOST" = "vof-mailer" ]; then
    echo "!! Revolt.toml already points at vof-mailer but compose.override.yml doesn't have it. Stopping."
    exit 1
  fi
  PORT="$(smtp_setting port)"
  SECURITY=tls
  if [ "$(smtp_setting use_starttls)" = "true" ]; then SECURITY=starttls; fi
  if [ "$(smtp_setting use_tls)" = "false" ]; then SECURITY=none; fi
  if [ -z "$PORT" ]; then
    if [ "$SECURITY" = "tls" ]; then PORT=465; else PORT=587; fi
  fi
  echo "== Mail goes out through $HOST:$PORT ($SECURITY)"

  if [ -f compose.override.yml ]; then
    cp compose.override.yml "compose.override.yml.bak-$STAMP"
    head -1 compose.override.yml | grep -q "^services:" || { echo "!! compose.override.yml doesn't start with 'services:'. Stopping so nothing breaks."; exit 1; }
  else
    echo "services:" > compose.override.yml
  fi
  # Adding at the end only works while 'services:' is the file's only section
  if [ "$(grep -c '^[a-z]' compose.override.yml)" -ne 1 ]; then
    echo "!! compose.override.yml has other sections. Stopping so nothing breaks."
    exit 1
  fi
  [ -z "$(tail -c1 compose.override.yml)" ] || echo >> compose.override.yml
  cat >> compose.override.yml <<EOF
  vof-mailer:
    build: https://github.com/joinvof/for-web.git#$BRANCH:vof-services/mailer
    restart: always
    environment:
      APP_URL: $APP_URL
      FROM_NAME: VOF
      UPSTREAM_HOST: $HOST
      UPSTREAM_PORT: "$PORT"
      UPSTREAM_SECURITY: $SECURITY
    read_only: true
    mem_limit: 256m
EOF
  if ! docker compose config -q; then
    echo "!! The compose file didn't check out; putting the old one back."
    if [ -f "compose.override.yml.bak-$STAMP" ]; then
      cp "compose.override.yml.bak-$STAMP" compose.override.yml
    else
      rm compose.override.yml
    fi
    exit 1
  fi
  echo "== Added vof-mailer to compose.override.yml"
fi

# 3. Build and start ----------------------------------------------------------
docker compose build --no-cache vof-mailer
docker compose up -d --no-deps vof-mailer
sleep 3

# 4. Send the samples ---------------------------------------------------------
echo "== Sending samples to $SAMPLE_TO"
if ! python3 - "$SAMPLE_TO" <<'PY' | docker compose exec -T vof-mailer node send-samples.mjs
import json, sys, tomllib
smtp = tomllib.load(open("Revolt.toml", "rb"))["api"]["smtp"]
print(json.dumps({
    "username": smtp["username"],
    "password": smtp["password"],
    "from": smtp["from_address"],
    "to": sys.argv[1],
}))
PY
then
  echo "!! The samples didn't go out, so the chat server was NOT switched over."
  echo "   Emails keep working as before. What went wrong:"
  docker compose logs --tail 5 vof-mailer
  exit 1
fi

# 5. Point the chat server at it ----------------------------------------------
if [ "$HOST" = "vof-mailer" ]; then
  echo "== Revolt.toml already points at vof-mailer"
else
  cp -p Revolt.toml "Revolt.toml.bak-$STAMP"
  python3 - <<'PY'
import re, tomllib
new = {"host": '"vof-mailer"', "port": "2525", "use_tls": "false", "use_starttls": "false"}
out, inside, found = [], False, False
for line in open("Revolt.toml").read().splitlines():
    if re.match(r"\s*\[", line):
        inside = re.match(r"\s*\[\s*api\.smtp\s*\]", line) is not None
        out.append(line)
        if inside:
            found = True
            out += [f"{key} = {value}" for key, value in new.items()]
        continue
    if inside and re.match(r"\s*(%s)\s*=" % "|".join(new), line):
        continue
    out.append(line)
text = "\n".join(out) + "\n"
if not found or tomllib.loads(text)["api"]["smtp"]["host"] != "vof-mailer":
    raise SystemExit("!! Could not find [api.smtp] in Revolt.toml. Nothing changed.")
open("Revolt.toml", "w").write(text)
PY
  docker compose restart api
  echo "== The chat server now sends its emails through VOF Mailer"
  echo "   Undo: cd $STOAT_DIR && cp Revolt.toml.bak-$STAMP Revolt.toml && docker compose restart api"
fi

echo
echo "== Done. Look for 4 sample emails from VOF in $SAMPLE_TO"
echo "   Logs: cd $STOAT_DIR && docker compose logs -f vof-mailer"
