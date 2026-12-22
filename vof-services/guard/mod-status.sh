#!/usr/bin/env bash
# Let moderators remove an offensive status text.
#
#   curl -fsSLo /tmp/vof-mod-status.sh https://raw.githubusercontent.com/joinvof/for-web/vof/vof-services/guard/mod-status.sh
#   bash /tmp/vof-mod-status.sh
#
# Makes the VOF_Status platform bot (or reuses it), saves its token in
# vof-guard.env and rebuilds VOF Guard. Other settings are left alone. The
# token is as powerful as an admin login, so it is never printed.
set -euo pipefail

STOAT_DIR="${STOAT_DIR:-/root/stoat}"
SERVER_ID="${VOF_SERVER_ID:-01MA15BH5YSRENYH3VDMBNZ1YG}"

cd "$STOAT_DIR"
if [ ! -f vof-guard.env ]; then
  echo "!! VOF Guard isn't installed here ($STOAT_DIR/vof-guard.env is missing)."
  exit 1
fi

# 1. The bot -------------------------------------------------------------------
OUT="$(docker compose exec -T database mongosh revolt --quiet --eval "
  const crypto = require('crypto');
  const server = db.servers.findOne({ _id: '$SERVER_ID' });
  if (!server) print('ERROR=server $SERVER_ID not found');
  else {
    const abc = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
    let user = db.users.findOne({
      username: 'VOF_Status', 'bot.owner': server.owner, privileged: true,
    });
    if (!user) {
      let t = Date.now(), id = '';
      for (let i = 0; i < 10; i++) { id = abc[t % 32] + id; t = Math.floor(t / 32); }
      id += Array.from(crypto.randomBytes(16), b => abc[b % 32]).join('');
      user = {
        _id: id, username: 'VOF_Status',
        discriminator: String(crypto.randomInt(1000, 9999)),
        bot: { owner: server.owner }, privileged: true,
        last_acknowledged_policy_change: NumberLong(String(Date.now())),
      };
      db.users.insertOne(user);
    }
    let bot = db.bots.findOne({ _id: user._id });
    if (!bot) {
      bot = {
        _id: user._id, owner: server.owner, public: false,
        token: crypto.randomBytes(48).toString('base64url'),
      };
      db.bots.insertOne(bot);
    }
    print('TOKEN=' + bot.token);
  }
" </dev/null)"
TOKEN="$(sed -n 's/^TOKEN=//p' <<<"$OUT" | tr -d '\r' | tail -n 1)"
if [ -z "$TOKEN" ]; then
  echo "!! Could not make the bot: $(grep '^ERROR=' <<<"$OUT" || echo "unexpected answer from the database")"
  exit 1
fi
echo "== Platform bot VOF_Status is ready"

# 2. The setting ---------------------------------------------------------------
BACKUP="vof-guard.env.bak-$(date +%Y%m%d-%H%M%S)"
cp -p vof-guard.env "$BACKUP"
chmod 600 vof-guard.env "$BACKUP"
sed -i '/^STATUS_BOT_TOKEN=/d' vof-guard.env
# Make sure the file ends in a newline before adding to it
[ -z "$(tail -c 1 vof-guard.env)" ] || echo >> vof-guard.env
echo "STATUS_BOT_TOKEN=$TOKEN" >> vof-guard.env

# 3. Restart VOF Guard on the latest code --------------------------------------
docker compose build --no-cache vof-guard
docker compose up -d vof-guard
sleep 3
LOGS="$(docker compose logs --tail 20 vof-guard)"
if ! grep -q "status removal on" <<<"$LOGS"; then
  echo "$LOGS"
  echo "!! VOF Guard did not start with status removal on. See the lines above."
  exit 1
fi

echo
echo "== Done. Moderators can now right-click a member and choose Remove status text."
