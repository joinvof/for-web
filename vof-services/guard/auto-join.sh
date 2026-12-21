#!/usr/bin/env bash
# Put every new VOF account in the MarkZ server as soon as they sign up.
#
#   curl -fsSLo /tmp/vof-auto-join.sh https://raw.githubusercontent.com/joinvof/for-web/vof/vof-services/guard/auto-join.sh
#   bash /tmp/vof-auto-join.sh
#
# Makes a server invite (or reuses the one from last time), saves it in
# vof-guard.env and rebuilds VOF Guard. Other settings are left alone.
set -euo pipefail

STOAT_DIR="${STOAT_DIR:-/root/stoat}"
SERVER_ID="${VOF_SERVER_ID:-01MA15BH5YSRENYH3VDMBNZ1YG}"
WEB_URL="${WEB_URL:-https://chat.joinvof.com}"

cd "$STOAT_DIR"
if [ ! -f vof-guard.env ]; then
  echo "!! VOF Guard isn't installed here ($STOAT_DIR/vof-guard.env is missing)."
  exit 1
fi

# 1. The invite ---------------------------------------------------------------
OLD="$(sed -n 's/^AUTO_JOIN_INVITE=//p' vof-guard.env | tail -n 1)"
if [[ ! "$OLD" =~ ^[A-Za-z0-9]*$ ]]; then OLD=""; fi

OUT="$(docker compose exec -T database mongosh revolt --quiet --eval "
  const old = '$OLD';
  const ok = old && db.channel_invites.findOne({
    _id: old, type: 'Server', server: '$SERVER_ID',
    max_uses: null, expires: null,
  });
  if (ok) print('INVITE=' + old);
  else {
    const server = db.servers.findOne({ _id: '$SERVER_ID' });
    if (!server) print('ERROR=server $SERVER_ID not found');
    else {
      const channels = db.channels.find({
        _id: { \$in: server.channels }, channel_type: 'TextChannel',
      }).toArray();
      const channel = channels.find(c => /community\s+lounge/i.test(c.name)) || channels[0];
      if (!channel) print('ERROR=the server has no text channel');
      else {
        const abc = 'ABCDEFGHJKMNPQRSTVWXYZabcdefghjkmnpqrstvwxyz23456789';
        const code = Array.from(require('crypto').randomBytes(10), b => abc[b % abc.length]).join('');
        db.channel_invites.insertOne({
          _id: code, type: 'Server', server: server._id,
          creator: server.owner, channel: channel._id, uses: NumberLong(0),
        });
        print('INVITE=' + code);
      }
    }
  }
" </dev/null)"
CODE="$(sed -n 's/^INVITE=//p' <<<"$OUT" | tr -d '\r' | tail -n 1)"
if [ -z "$CODE" ]; then
  echo "!! Could not make a server invite: $OUT"
  exit 1
fi
echo "== Server invite: $CODE"

# 2. The setting --------------------------------------------------------------
cp vof-guard.env "vof-guard.env.bak-$(date +%Y%m%d-%H%M%S)"
sed -i '/^AUTO_JOIN_INVITE=/d' vof-guard.env
# Make sure the file ends in a newline before adding to it
[ -z "$(tail -c 1 vof-guard.env)" ] || echo >> vof-guard.env
echo "AUTO_JOIN_INVITE=$CODE" >> vof-guard.env

# 3. Restart VOF Guard on the latest code -------------------------------------
docker compose build --no-cache vof-guard
docker compose up -d vof-guard
sleep 3
LOGS="$(docker compose logs --tail 20 vof-guard)"
if ! grep -q "auto-join on" <<<"$LOGS"; then
  echo "$LOGS"
  echo "!! VOF Guard did not start with auto-join on. See the lines above."
  exit 1
fi

echo
echo "== Done. New accounts now start in the MarkZ server."
echo "   Accounts made before this can join by opening: $WEB_URL/invite/$CODE"
