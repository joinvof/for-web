# VOF Guard

A small service that sits between Caddy and the Stoat API on chat.joinvof.com.
It enforces VOF's anti-impostor rules without forking the Stoat backend, and
keeps the sign-up and login records the Privacy page describes.

It is our own code and has no dependencies beyond Node.js.

## What it does

| Rule                                                                                                                                                                                                                            | Who it applies to                   | Env switch                         |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------- | ---------------------------------- |
| Usernames, display names and server nicknames can't look like staff (MarkZ, Admin, Mod, Support, VOF, Official, look-alikes such as `M4rkZ` or Cyrillic letters)                                                                | Everyone except staff               | `ENFORCE_NAMES`                    |
| No links in messages or edits (joinvof.com is allowed)                                                                                                                                                                          | Members without the Verified role   | `ENFORCE_LINKS`                    |
| No images or files in messages, DMs included, except in the channels listed in `UPLOAD_CHANNEL_IDS` (comma separated; `tools/vof-testers.py` adds the testers' bug reports channel)                                             | Members without the Verified role   | `ENFORCE_UPLOADS`                  |
| Can't send friend requests (accepting one is fine). Stoat already only lets friends DM each other, so this means only Verified members and staff can start a DM                                                                 | Members without the Verified role   | `ENFORCE_FRIEND_REQUESTS`          |
| Can't post under another name ("masquerade"), which Stoat allows in DMs by default                                                                                                                                              | Everyone except staff               | `ENFORCE_MASQUERADE`               |
| Can't set a profile picture (removing one is fine), since impostors copy staff photos                                                                                                                                           | Members without the Verified role   | `ENFORCE_AVATARS`                  |
| Can't create bots                                                                                                                                                                                                               | Everyone except instance admins     | `ENFORCE_BOTS`                     |
| An invite code makes one account only. (Stoat marks a code as used but still accepts it again.) Used codes are kept in `/data/used-invites.txt`                                                                                 | Everyone                            | `ENFORCE_ONE_USE_INVITES`          |
| Names that belong to a member who moved over from Telegram (their @username, and staff display names) can't be taken by anyone else, in any look-alike spelling. The list comes from the migration bot (`vof-services/migrate`) | Everyone except staff and the owner | `RESERVED_NAMES_URL` (empty = off) |

Staff means instance admins (`privileged`) and anyone holding a role listed in
`STAFF_ROLE_IDS` in the MarkZ server (`VOF_SERVER_ID`). Verified means the
role in `VERIFIED_ROLE_ID`, or staff. Bots (requests with `x-bot-token`) are not
checked.

A refused request gets HTTP 403 with
`{"type":"VofBlocked","reason":"links","message":"..."}`. The VOF web app shows
the message.

## New members land in the MarkZ server

A Stoat invite code only lets someone make an account; it doesn't put them in a
server. When `AUTO_JOIN_INVITE` is set to a server invite, the guard joins each
new account to that server the moment they pick a username, before the app
loads. It happens once per account, so someone who leaves stays out, and if it
fails the sign-up still goes through (`auto_join_failed` in the records).

Turn it on (safe to run again; it reuses the same invite and leaves every other
setting alone):

```bash
curl -fsSLo /tmp/vof-auto-join.sh https://raw.githubusercontent.com/joinvof/for-web/vof/vof-services/guard/auto-join.sh
bash /tmp/vof-auto-join.sh
```

Don't delete that invite in the server's settings, or new members stop being
joined. Run the script again to replace it. Empty `AUTO_JOIN_INVITE` in
`vof-guard.env` and run `docker compose up -d vof-guard` to turn it off.

## Moderators can remove an offensive status

A status belongs to the account, so Stoat only lets instance admins edit it.
When `STATUS_BOT_TOKEN` is set, staff can remove the status text of any MarkZ
server member who isn't staff (right-click the member, **Remove status text**).
The guard checks the request and sends that one fixed edit itself; staff get no
other power over accounts. Each removal is recorded as `status_removed`.

Turn it on (safe to run again):

```bash
curl -fsSLo /tmp/vof-mod-status.sh https://raw.githubusercontent.com/joinvof/for-web/vof/vof-services/guard/mod-status.sh
bash /tmp/vof-mod-status.sh
```

The script makes a platform bot called `VOF_Status` that is an instance admin
and is in no server. **Its token is as powerful as an admin login.** It stays in
`vof-guard.env` on the droplet; never post it or reuse it for another bot. To
turn this off, empty `STATUS_BOT_TOKEN`, run `docker compose up -d vof-guard`
and delete the bot in Settings, My Bots.

## Records

Each line in `/data/logs/YYYY-MM-DD.jsonl` is one event: `account_create`
(email, invite code, IP), `login`, `login_failed`, `onboard`, `auto_join`,
`auto_join_failed`, `status_removed`, `status_remove_failed`, `seen` (first
request per user per IP per day), name changes and `blocked` actions. Passwords
and session tokens are never written. Files older than `RETENTION_DAYS`
(default 90) are deleted automatically.

Look someone up on the droplet:

```bash
cd /root/stoat
docker compose exec vof-guard node lookup.mjs 01MA10H9C3BDWXGDZSYYC32XZV
docker compose exec vof-guard node lookup.mjs 203.0.113.9
```

## Install on the droplet

```bash
curl -fsSLo /tmp/vof-guard-install.sh https://raw.githubusercontent.com/joinvof/for-web/vof/vof-services/guard/install.sh
bash /tmp/vof-guard-install.sh
```

The script reads the MarkZ server's role ids from Mongo, writes
`vof-guard.env` and `compose.override.yml`, adds a route to the Caddyfile
(after taking a backup), builds the service and reloads Caddy. It prints an
undo command at the end.

Only the guarded routes (POST, PUT or PATCH on the paths in the Caddy matcher)
pass through the guard. Everything else goes straight to the API as before.

## Develop

```bash
npm test
```
