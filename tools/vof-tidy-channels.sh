#!/usr/bin/env bash
# Hide, show or move channels in the MarkZ server. Nothing is deleted.
#
#   bash vof-tidy-channels.sh hide "CIGS Intel Feed" "General"
#   bash vof-tidy-channels.sh show "CIGS Intel Feed"
#   bash vof-tidy-channels.sh move "Book Nook" "Life & Home"
#
# Run on the droplet. Names are matched without their emoji. Hidden channels
# stay visible to the server owner, VOF admins and any role that was given View
# Channel on the channel itself. People who have VOF open need to refresh.
set -euo pipefail

STOAT_DIR="${STOAT_DIR:-/root/stoat}"
SERVER_ID="${VOF_SERVER_ID:-01MA15BH5YSRENYH3VDMBNZ1YG}"

usage() {
  sed -n '4,6s/^# *//p' "$0"
  exit 1
}

ACTION="${1:-}"
[ $# -gt 0 ] && shift
case "$ACTION" in
  hide | show) [ $# -ge 1 ] || usage ;;
  move) [ $# -eq 2 ] || usage ;;
  *) usage ;;
esac

NAMES="$(python3 -c 'import json, sys; print(json.dumps(sys.argv[1:]))' "$@")"

cd "$STOAT_DIR"
docker compose exec -T database mongosh revolt --quiet --eval "
  const action = '$ACTION', names = $NAMES;
  const plain = s => s.replace(/[^\p{L}\p{N}]+/gu, ' ').trim().toLowerCase();
  const pick = (list, key, name) => {
    const found = list.filter(x => plain(x[key]) === plain(name));
    if (found.length === 1) return found[0];
    print('!! ' + name + ': found ' + found.length + ' with that name, nothing changed');
  };
  const server = db.servers.findOne({ _id: '$SERVER_ID' });
  if (!server) throw new Error('server $SERVER_ID not found');
  const channels = db.channels.find({ _id: { \$in: server.channels } }).toArray();

  if (action === 'move') {
    const channel = pick(channels, 'name', names[0]);
    const categories = server.categories ?? [];
    const target = pick(categories, 'title', names[1]);
    if (channel && target) {
      for (const c of categories) c.channels = c.channels.filter(id => id !== channel._id);
      target.channels.push(channel._id);
      db.servers.updateOne({ _id: server._id }, { \$set: { categories } });
      print('== ' + channel.name + ' is now in ' + target.title);
    }
  } else {
    const VIEW = 1n << 20n;
    const num = v => BigInt((v ?? 0).toString());
    for (const name of names) {
      const c = pick(channels, 'name', name);
      if (!c) continue;
      const a = num(c.default_permissions?.a), d = num(c.default_permissions?.d);
      db.channels.updateOne({ _id: c._id }, { \$set: { default_permissions: {
        a: Long((a & ~VIEW).toString()),
        d: Long((action === 'hide' ? d | VIEW : d & ~VIEW).toString()),
      } } });
      print('== ' + c.name + (action === 'hide' ? ' is now hidden' : ' is now visible'));
    }
  }
" </dev/null
