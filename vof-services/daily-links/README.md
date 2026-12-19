# MarkZ Daily Links bot (VOF)

Posts Mark's daily links emails to the **🔗 Daily Links** channel of the MarkZ VOF server on chat.joinvof.com.

It is a Google Apps Script that runs in the Google account that receives Mark's emails. It replaces the Telegram version: the Gmail parsing, YouTube video matching and de-duplication are the same, and only the posting side changed. It is VOF's own code and talks to the chat server only through the bot API, the same way any outside bot does.

## How it works

- Every 15 minutes, it searches Gmail (through the Gmail API advanced service, whose limits are far higher than GmailApp's daily quota) for `from:theoriginalmarkz@gmail.com` mail from the last day or so. It uses a dated search, not a label, so the old Gmail filter isn't needed and old mail isn't scanned. That old scanning is what used up the daily Gmail quota.
- It keeps emails whose subject starts with a weekday or says "links". It skips Reset Intelligence, Fwd: and Re:.
- It pulls out the links (at least 3, with no garbled titles) and finds that day's show on Mark's YouTube channel. It waits up to 3 hours for the show to go up.
- It posts Markdown through `POST /channels/{id}/messages` with `x-bot-token`. Each post is one message: VOF's `message_length` is raised to 6,000 bytes in Revolt.toml (the stock limit is 2,000). A post that is still too long is split, with the footer on the last part.
  - Article links are written `[title](<url>)`, so VOF doesn't add a preview card for each one. Only the video link gets a preview.
  - Each part is sent with an `Idempotency-Key`, so a retry can't post it twice.
- The "already posted" state is kept in Script Properties as `vof_<gmailMessageId>` (`ok` / `partial` / `err`). Each email also gets the Gmail label `VOF-Posted` or `VOF-Error`.
- Failures are emailed to the script owner. If `ALERT_CHANNEL_NAME` is set, they're also posted to that staff channel.
- VOF Guard lets requests made with a bot token through, so the bot's links aren't blocked.

## Setup

1. **Create the bot on VOF.** Go to Settings → My Bots → Create Bot. Then open the bot → Invite Bot → MarkZ VOF.
2. **Let it post in Daily Links.**
   - In the server settings, open Roles and create a `Bots` role. Give that role to the bot under Members.
   - In 🔗 Daily Links, open Edit channel → Permissions → `Bots`. Set **Send Messages** and **Send Embeds** to allow.
3. **Store the token.**
   - Open the bot in My Bots and click Copy Token.
   - In the Apps Script project, go to Project Settings → Script properties and add `VOF_BOT_TOKEN`.
   - Don't paste the token anywhere else.
4. **Replace the code.** Replace `Code.gs` in the Apps Script project with this folder's `Code.gs`. `appsscript.json` is unchanged.
5. **Run** `checkSetup`, then `goLive`. `goLive` starts the 15-minute watcher and posts the backlog since `BACKFILL_SINCE` (Dec 1), oldest first, 4 every 30 minutes. New emails wait until the backlog is done.

`testLatest` prints the newest post in the log without posting. `dryRunBackfill` lists the backlog without posting.
