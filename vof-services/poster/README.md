# VOF poster

The one posting module every VOF bot uses to post to chat.joinvof.com: the
Intel Feed, Dinar Guru Roundup, Precious Metals, stream alerts, CIGS, the
moderation bot, Reset Intelligence, and the `vof-post` command that replaces
the one-off Telegram posting scripts.

Each bot keeps its own fetching and filtering code and only swaps its
Telegram `sendMessage` for `vof.send(...)`.

It is our own code and has no dependencies beyond Node.js 20+.

## What it takes care of

| Problem | What the module does |
| --- | --- |
| VOF caps a message at 2000 **bytes** (not characters), and embed text counts toward it. An emoji is 4 bytes, a curly apostrophe 3. | Measures bytes. Long text is split at blank lines, then line breaks, then spaces, never inside a link or emoji. Code blocks are closed and reopened across parts. |
| Rate limits (HTTP 429) | Waits the time VOF asks for and tries again. Also pauses on its own when VOF says the limit is about to run out. Requests from one bot go out one at a time. |
| Server hiccups and dropped connections | Retries up to 4 times. Every message carries an `Idempotency-Key`, so a retry after a lost reply never posts twice. |
| Posting the same article again after a restart | `SeenStore` keeps a small JSON file of what was already posted. |
| Channel ids are hard to keep track of | Channels can be given by name: `"Daily Links"`, `"daily-links"` and `"📰 Daily Links"` all match. |
| Telegram-style cards and buttons | Embeds (title, text, link, colour, picture), file uploads, replies, reactions to tap, silent posts, `@everyone`, and posting under another name and picture (masquerade). |
| Unclear failures | Errors say what to fix, e.g. which permission the bot's role is missing. |

## Use it in a bot

```js
import { VofClient, SeenStore, link, escapeMarkdown, packBlocks } from '../poster/vof.mjs';

const vof = new VofClient({ name: 'intel-feed' }); // reads VOF_BOT_TOKEN, VOF_SERVER_ID
const seen = new SeenStore('/data/intel-feed.seen.json');

// Intel Feed: up to 8 new articles in as few messages as fit.
const fresh = articles.filter(a => !seen.has(a.url)).slice(0, 8);
if (fresh.length) {
  const lines = fresh.map(a => `– ${link(a.title, a.url)} · ${escapeMarkdown(a.source)}`);
  const posts = packBlocks(lines, { header: '🛰️ **Intel Feed**\n', contHeader: '🛰️ **Intel Feed (cont.)**\n' });
  await vof.sendAll('Markz Intel Feed', posts);
  fresh.forEach(a => seen.add(a.url));
}

// Stream alert as a card, notifying everyone in the room.
await vof.send('Coffee with MarkZ', {
  content: '🔴 **Coffee with MarkZ is LIVE**',
  embeds: [{ title: video.title, url: video.url, colour: '#B91C1C', description: 'Tap to watch.' }],
  mentionEveryone: true,
});

// Post under a different name and picture (one bot account, several "voices").
await vof.send('Precious Metals', { content: report, as: { name: 'Metals Desk', avatar: 'https://…/metals.png' } });

// Tell staff when something breaks. Never throws.
await vof.alert('Admin Hub', 'Dinar Guru feed returned 500', err.stack);
```

Also: `vof.edit(channel, id, {content})`, `vof.remove(channel, id)`,
`vof.pin(channel, id)`, `vof.recent(channel)`, `vof.upload(path)`,
`vof.listChannels()`, `vof.me()`, and `vof.request(method, path, body)` for
any other API call.

Text helpers (`text.mjs`): `link(text, url)` makes a link without a preview
card (pass `{preview: true}` for a video you want embedded), `quietUrl(url)`,
`escapeMarkdown(text)` (stops `$`, `*`, `||`, `<` and `#` from formatting),
`splitText`, `packBlocks`, `byteLength`, `clipChars`, `clipBytes`.

### Bringing it into a service

Services live next to each other in `vof-services/`, so import it by path:
`import { VofClient } from '../poster/vof.mjs'`. In a service's Dockerfile, build
from the `vof-services` folder so both are copied:

```dockerfile
FROM node:22-alpine
WORKDIR /app
COPY poster/ ./poster/
COPY intel-feed/ ./intel-feed/
CMD ["node", "intel-feed/main.mjs"]
```

and in `compose.override.yml`:
`build: { context: "https://github.com/joinvof/for-web.git#vof:vof-services", dockerfile: intel-feed/Dockerfile }`.

Bots written in another language (Apps Script, Python) can call `vof-post`, or
copy the rules above: count bytes, wrap URLs in `<...>`, send an
`Idempotency-Key`, wait on 429.

## `vof-post`: post as a bot from the command line

```bash
vof-post -c "Daily Links" "Good morning, VOF!"
vof-post -c "Announcements" --text-file post.md --pin
vof-post -c "Coffee with MarkZ" --title "We're LIVE" --url https://youtu.be/… --colour "#B91C1C" "Tap to watch"
vof-post -c "Recipe Room" --file photo.jpg "Tonight's recipe"
vof-post -c "Daily Links" --dry-run --text-file long.md   # shows how it would be split
vof-post --list-channels
vof-post --whoami
```

`vof-post --help` lists every option. Files are read as UTF-8 (a Windows BOM is
removed), so curly apostrophes and emoji come through unchanged.

## Set up a bot account

1. In VOF, **Settings > My Bots > Create a bot**. Copy its token. Only staff can
   create bots (VOF Guard blocks everyone else).
2. Add the bot to the MarkZ server (the bot's page has an invite option).
3. Give it the server role **Bots**, with **Send Messages** and **Send Embeds**.
   Add **Upload Files** if it posts pictures, **Masquerade** if it uses `as`,
   **Mention Everyone** for `@everyone` alerts, and **Manage Messages** to pin.
   Read-only channels deny Send Messages to everyone, so also allow it for the
   Bots role on each of those channels.
4. Set `VOF_BOT_TOKEN` (and `VOF_SERVER_ID=01MA15BH5YSRENYH3VDMBNZ1YG` for
   channel names) in the bot's environment. Never commit the token.

VOF Guard does not check requests made with a bot token, so bots can post
links and images without the Verified role.

## Settings

| Variable | Default | |
| --- | --- | --- |
| `VOF_BOT_TOKEN` | (required) | the bot's token |
| `VOF_SERVER_ID` | | the MarkZ server, needed to find channels by name |
| `VOF_API_URL` | `https://chat.joinvof.com/api` | |
| `VOF_AUTUMN_URL` | API URL with `/api` → `/autumn` | file server for uploads |
| `VOF_MESSAGE_LIMIT` | `2000` | bytes per message; match `message_length` in `Revolt.toml` |

## Tests

```bash
cd vof-services/poster && npm test
```

The tests run against a fake VOF API; nothing is posted.
