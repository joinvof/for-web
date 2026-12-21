# VOF moderation bot

Replaces Rose Bot and Combot from the Telegram group. It is our own service: it
listens to chat.joinvof.com as the **VOF Guard** bot account and uses the normal
Stoat API. No changes to the Stoat backend, no dependencies beyond Node.js 22.

VOF Guard the *proxy* (`vof-services/guard`) stops links, uploads and staff-like
names before they are posted. This bot handles behaviour after that.

## What it does

| Rule | Default | What happens |
| --- | --- | --- |
| Flood | 10 messages in 20 seconds, across all channels | Messages removed, member muted |
| Repeats | The same text 3 times in 10 minutes, across all channels. Only texts of 25+ letters count, so "Amen" or "Good morning" never do | First time: extra copies removed and a friendly warning. Again within 10 minutes: muted |
| New members, first 24 hours | 5 messages in 10 seconds, or more than 5 people tagged in one message | Muted |
| Copy-paste raid | The same text (40+ letters) from 3 different new members in 10 minutes | Copies removed, staff alerted, nobody muted |

Mutes last 10 minutes, then 1 hour, then 24 hours for repeat offences within 7
days. They are normal Stoat timeouts, so they end on their own and show in the
app. Every action is reported in **🛡 Staff Alerts** with the text and the undo command.

"New member" limits skip anyone with a role in `TRUSTED_ROLES` (Verified and
Telegram OG). Staff are never limited: that is anyone whose role can kick, ban,
time out or manage messages. Bots are ignored.

Every setting is in `/root/stoat/vof-moderator.env`. After a change:
`cd /root/stoat && docker compose up -d vof-moderator`. `ENFORCE=false` makes it
alert staff without deleting or muting.

## Welcome message

New members are welcomed in Community Lounge. Arrivals are grouped, with at most
one message every 5 minutes, and the previous welcome is removed, so a wave of
hundreds doesn't fill the room.

## Commands

A command works only if the person's role already has the matching permission in
the server settings.

| Command | Who | |
| --- | --- | --- |
| `/notes`, `/get name`, `#name` | Everyone | List or show saved notes |
| `/save name text`, or reply with `/save name` | Manage Messages | Save a note |
| `/clear name` | Manage Messages | Delete a note |
| `/welcome`, `/welcome set …`, `reset`, `on`, `off` | Manage Messages | Welcome message; `{names}`, `{server}` and `{rules}` are filled in |
| `/mute @name 1h reason`, or reply with `/mute 1h` | Timeout Members | Mute (1 minute to 28 days, 1 hour if no time given) |
| `/unmute @name` | Timeout Members | Unmute and clear strikes |
| `/slow 30`, `/slow 5m`, `/slow off` | Manage Channel | Stoat's own slow mode for that channel |
| `/modhelp` | Staff | This list |

## Install on the droplet

```bash
curl -fsSLo /tmp/vof-moderator-install.sh https://raw.githubusercontent.com/joinvof/for-web/vof/vof-services/moderator/install.sh
bash /tmp/vof-moderator-install.sh
```

It asks for the VOF Guard bot token, then uses your own login once
(`setup-bot.py`) to add the bot to the server, make its role under the staff
roles, and let it into Staff Alerts. Notes, strikes and the welcome text are kept
in `/root/stoat/data/vof-moderator/moderator.json`.

## Limits to know about

- It acts after a message is posted, so a flood is visible for a moment.
- It misses messages sent while it is restarting or reconnecting.
- Edited messages are not checked again.

## Develop

```bash
npm test
```
