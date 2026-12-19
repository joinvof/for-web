# VOF Telegram move bot

Moves the ~5,600 members of the MarkZ VOF Telegram group onto chat.joinvof.com,
one verified member at a time.

1. A member taps **Join VOF** on the pinned post in the Telegram group. That opens a
   private chat with the bot.
2. The bot checks with Telegram that they are in the group right now and not banned.
3. It makes a **one-use invite code tied to their Telegram id** (`VOF-7KQ2-M9XD`) and
   sends a **Create my VOF account** button that opens
   `chat.joinvof.com/login/create/<code>` with the code already filled in. Asking
   again gives the same code, never a second one. Unused codes run out after 7 days
   and are removed.
4. When the code is used, the bot links the new VOF account to their Telegram id and
   sends a **Join the MarkZ room** button (a server invite it makes in Community
   Lounge).
5. Once they are in the MarkZ server it gives them the **Telegram OG** role (made
   automatically, gold), and Telegram admins get **Admin** or **Moderator**.
6. Their Telegram @username is reserved for them on VOF, and Telegram staff names are
   reserved from the start, through VOF Guard.
7. A pinned post in the group shows a live "**X of 5,600 moved over**" counter.

## Safety

- **One account per code.** Stoat v0.16.5 marks a code as used but still accepts it
  again. VOF Guard (`ENFORCE_ONE_USE_INVITES`) now refuses a code that has already made
  an account. Install the guard update before handing out codes; the installer does it.
- **Codes can't be passed on.** Each code belongs to one Telegram id. If a code is used
  with an email that already had a VOF account (Stoat reuses that account), the bot
  does not link it, tells the member, and asks staff to check (`/link` fixes it).
- **Waves** keep day one calm: `closed` (nobody yet), `staff` (Telegram admins),
  `early` (staff plus the `/allow` list), `all`. People who ask early go on a waitlist
  and get their code by Telegram message the moment their wave opens. At most
  `MAX_CODES_PER_HOUR` (300) codes go out per hour; staff skip that limit.
- **Admin commands** only work for the bot's owners and admins of the Telegram group.
- Records (Telegram id, @username, name, VOF user id, times) are kept in the
  `vof_migrate` database on the VOF MongoDB. The Privacy page should mention this.

## Email verification

Sign-up sends a verification email through Postmark. While Postmark is still in test
mode, it only delivers to @joinvof.com addresses, and Stoat refuses the sign-up when
the email can't be sent. **Don't open a wave until Postmark approves the account.**
You can test the whole flow yourself with an @joinvof.com email first.

## Admin commands (private chat with the bot)

| Command | What it does |
| --- | --- |
| `/status` | Moved over, accounts made, codes out, waitlist, this hour's codes |
| `/wave closed\|staff\|early\|all` | Who can get a code |
| `/allow @user 12345 ...` / `/disallow` | The early-wave list |
| `/post` | Post the Join VOF message in the group and pin it (`/vofpost` in the group works too) |
| `/find @user`, Telegram id or VOF id | One member's record |
| `/reset @user` | Cancel their code so they can get a new one |
| `/link @user-or-id VOF-user-id` | Link someone who already had a VOF account (staff, testers) |

## Install on the droplet

What you need first:

1. **A new Telegram bot.** In Telegram, open @BotFather, send `/newbot`, name it
   (e.g. "VOF Move", username like `VOFMoveBot`). Keep the token it gives you
   private. Then `/setuserpic` (use `outputs/bot-avatars/vof-verify-avatar-512.png`)
   and `/setdescription`.
2. **The VOF Verify bot on VOF.** VOF: Settings > My Bots > the VOF Verify bot
   (create it if needed) > copy its token. Invite it to the MarkZ server. Give its
   role **Manage Roles**, **Assign Roles** and **Invite Others** (this Stoat version lists Assign Roles separately), and drag that role **above
   Moderator** in the role list (above Admin too if Telegram admins should become
   VOF Admins automatically; otherwise the bot asks staff to do it).

Then on the droplet:

```bash
curl -fsSLo /tmp/vof-migrate-install.sh https://raw.githubusercontent.com/joinvof/for-web/vof/vof-services/migrate/install.sh
bash /tmp/vof-migrate-install.sh
```

It asks for both tokens (hidden), adds the service, updates VOF Guard, runs a check
and asks before starting. Then in Telegram:

1. Add the bot to the MarkZ group as an admin with **Pin messages** and **Delete messages**.
2. In the group, send `/vofsetup <SETUP_CODE>` (the installer prints it). The bot
   deletes that message and makes you its owner.
3. In a private chat with the bot: `/help`, then try it yourself (owners can always
   get a code), then `/post` and `/wave staff`.

Settings live in `/root/stoat/vof-migrate.env`. After changing them:
`docker compose up -d vof-migrate`.

## Develop

```bash
npm install
npm test
```
