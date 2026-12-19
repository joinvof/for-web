# MarkZ Intel for VOF

The VOF version of the Telegram **@MarkzIntelBot**. It posts into the MarkZ
server on chat.joinvof.com through the shared [`poster`](../poster) module.

| Job | When | Where it posts |
| --- | --- | --- |
| **Intel Feed**: 11 RSS feeds, the CBI news page, NewsAPI and GNews (if keys are set). Same keywords, categories and duplicate checks as before. Up to 8 stories per run; breaking news goes out right away. | every 15 min | MarkZ Intel Feed |
| **Dinar Guru Roundup**: Dinar Detectives and Dinar Recaps, leaving out MarkZ's own content, with the guru disclaimer on each post. | every 45 min | Dinar Guru Roundup |
| **Precious Metals**: gold, silver, platinum and palladium from metals.dev, plus the Miles Franklin partner block. | daily 9:00 AM Eastern | Precious Metals |
| **Live stream alerts**: YouTube and Rumble. The show is picked by title, then by time slot. If the second platform goes live within 5 minutes, the first post is edited to add it. | every 2 min | Coffee with MarkZ, Evening News with MarkZ, Whiskey and Wisdom, otherwise Announcements |
| **Chat commands**: `/metals` (prices, cached for an hour to stay inside metals.dev's free plan) and `/news` (last 5 headlines). | on demand | where they're typed |
| **Store links**: every 5th Intel post (every 8th guru post) ends with a Freedom Forged Coffee or MrHeals link. On Telegram this was a button. | | |

### Changes from the Telegram bot

- One message per story, with a link preview card, like Telegram's web preview.
- Telegram buttons became links. Store links go to freedomforged.coffee and
  mrheals.com instead of the Telegram store bots.
- The SQLite database is now one JSON file (`/data/intel-state.json`). It holds
  what was posted, the 7-day duplicate memory and the stream state.
- Stories waiting in the queue for more than 48 hours are dropped instead of
  posting stale news days later.
- On the very first run, breaking news waits in the normal queue. Otherwise
  everything that matched "alert" or "developing" that day would post at once.
- The metals time is in Eastern time, so it stays at 9 AM through daylight
  saving changes. The old bot used 14:00 UTC.
- A new show stream that starts right after another one, such as Whiskey and
  Wisdom after Evening News, now gets its own alert.
- Not carried over: the impersonation and photo guard (VOF Guard covers names,
  and photos are Verified-only), the all-caps filter (it moves to the moderation
  bot), keyword DM subscriptions (`/subscribe`), and AI summaries, which were
  switched off.

## Install on the droplet

First, in VOF:

1. Create the bot: **Settings > My Bots > Create a bot** (for example, "MarkZ
   Intel"). Give it the MarkZ Show avatar if you like. Keep the token private.
2. Add it to the MarkZ server and give it the **Bots** role.
3. The Bots role needs **Send Messages** and **Send Embeds** (plus **Mention
   Everyone** if you turn on `STREAM_MENTION_EVERYONE`). MarkZ Intel Feed, Dinar Guru Roundup
   and Announcements are read-only, so on each of those channels open
   **Permissions** and allow Send Messages for the Bots role.

Then on the droplet:

```bash
curl -fsSLo /tmp/vof-intel-install.sh https://raw.githubusercontent.com/joinvof/for-web/vof/vof-services/intel/install.sh
bash /tmp/vof-intel-install.sh
```

It asks for the bot token and the API keys (hidden as you paste), checks that
it can see every channel, shows a dry run of the Intel Feed and what's live
now, and asks before it starts posting.

The API keys are in the old bot's settings on the old droplet:
`grep -E '^(METALS_API_KEY|NEWSAPI_KEY|GNEWS_KEY|YOUTUBE_API_KEY)=' /opt/markz-bot/.env`

Once VOF is live for members, stop the Telegram bot's VOF-duplicated jobs, or
the whole bot: `systemctl stop markz-bot` on the old droplet.

## Everyday commands (on the droplet, in /root/stoat)

```bash
docker compose logs -f vof-intel                                   # watch it work
docker compose run --rm vof-intel node intel/main.mjs --check      # bot + channels OK?
docker compose run --rm vof-intel node intel/main.mjs --streamtest # what's live now
docker compose run --rm vof-intel node intel/main.mjs --once metals   # post metals now
docker compose run --rm vof-intel node intel/main.mjs --once news --dry-run  # preview, posts nothing
docker compose stop vof-intel                                      # pause everything
nano vof-intel.env && docker compose up -d vof-intel               # change a setting
```

All settings are in `/root/stoat/vof-intel.env`. Each part can be switched off
there (`NEWS_ENABLED=false` and so on).

## Tests

```bash
cd vof-services/intel && npm test
```

The tests use saved copies of feeds and pages and a fake VOF; nothing goes out.
