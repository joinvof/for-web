#!/usr/bin/env node
// vof-post: post to a VOF channel as a bot, from the command line.
// Replaces the one-off Telegram posting scripts and the desktop post formatter.

import { realpathSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { VofClient, VofError, byteLength, splitText } from './vof.mjs';

const HELP = `Post to a VOF channel as a bot.

Usage:
  vof-post -c "Daily Links" "Message text"
  vof-post -c "Daily Links" --text-file post.md
  echo "text" | vof-post -c "Daily Links" -
  vof-post -c Announcements --title "Coffee with MarkZ is live" --url https://youtu.be/... "Join us"
  vof-post --list-channels
  vof-post --whoami

Options:
  -c, --channel NAME|ID   where to post (names ignore emoji, case and spaces)
  --text-file PATH        read the message from a UTF-8 file
  --file PATH             attach a file or image (repeat for more, up to 5)
  --title TEXT            post as a card: title on top, the text below it
  --url URL               card link        --colour #HEX   card stripe colour
  --image PATH            picture inside the card
  --as NAME               show a different name on the post (bot needs Masquerade)
  --avatar URL            show a different picture with --as
  --reply MESSAGE_ID      reply to a message
  --silent                no notifications
  --everyone              notify everyone in the channel (needs Mention Everyone)
  --pin                   pin the (first) message after posting
  --dry-run               show how the text would be split; send nothing
  -h, --help

Environment:
  VOF_BOT_TOKEN   bot token (VOF: Settings > My Bots)   [required unless --dry-run]
  VOF_SERVER_ID   MarkZ server id, to find channels by name
  VOF_API_URL     default https://chat.joinvof.com/api
`;

function parse(argv) {
  const o = { files: [], text: [] };
  const val = (i, flag) => {
    if (i + 1 >= argv.length) throw new VofError(`${flag} needs a value.`);
    return argv[i + 1];
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    switch (a) {
      case '-h': case '--help': o.help = true; break;
      case '-c': case '--channel': o.channel = val(i, a); i++; break;
      case '--text-file': o.textFile = val(i, a); i++; break;
      case '--file': o.files.push(val(i, a)); i++; break;
      case '--title': o.title = val(i, a); i++; break;
      case '--url': o.url = val(i, a); i++; break;
      case '--colour': case '--color': o.colour = val(i, a); i++; break;
      case '--image': o.image = val(i, a); i++; break;
      case '--as': o.as = val(i, a); i++; break;
      case '--avatar': o.avatar = val(i, a); i++; break;
      case '--reply': o.reply = val(i, a); i++; break;
      case '--silent': o.silent = true; break;
      case '--everyone': o.everyone = true; break;
      case '--pin': o.pin = true; break;
      case '--dry-run': o.dryRun = true; break;
      case '--list-channels': o.list = true; break;
      case '--whoami': o.whoami = true; break;
      case '-': o.stdin = true; break;
      default:
        if (a.startsWith('--')) throw new VofError(`Unknown option ${a}. See --help.`);
        o.text.push(a);
    }
  }
  return o;
}

async function readStdin() {
  const chunks = [];
  for await (const c of process.stdin) chunks.push(c);
  return Buffer.concat(chunks).toString('utf8');
}

export async function main(argv = process.argv.slice(2), { client, out = console } = {}) {
  const o = parse(argv);
  if (o.help || (!argv.length)) { out.log(HELP); return 0; }

  let text = o.text.join(' ');
  if (o.textFile) text = await readFile(o.textFile, 'utf8');
  if (o.stdin) text = await readStdin();
  text = text.replace(/^\uFEFF/, ''); // Windows editors add a BOM

  const vof = client ?? new VofClient({ name: 'vof-post' });

  if (o.dryRun) {
    const parts = o.title ? [text] : splitText(text, vof.maxBytes);
    out.log(`${parts.length} message(s) to ${o.channel ?? '(no channel given)'}:`);
    parts.forEach((p, i) => out.log(`\n--- message ${i + 1} (${byteLength(p)} of ${vof.maxBytes} bytes) ---\n${p}`));
    return 0;
  }
  if (o.whoami) {
    const me = await vof.me();
    out.log(`${me.display_name ?? me.username} (${me.username}#${me.discriminator}) id ${me._id}${me.bot ? ', bot' : ''}`);
    return 0;
  }
  if (o.list) {
    for (const c of await vof.listChannels()) out.log(`${c.id}  ${c.name}`);
    return 0;
  }
  if (!o.channel) throw new VofError('Say where to post with -c "Channel name". See --help.');

  const msg = { files: o.files, replyTo: o.reply, silent: o.silent, mentionEveryone: o.everyone };
  if (o.title) msg.embeds = [{ title: o.title, description: text.trim() || undefined, url: o.url, colour: o.colour, image: o.image }];
  else msg.content = text;
  if (o.as) msg.as = { name: o.as, avatar: o.avatar };

  const sent = await vof.send(o.channel, msg);
  if (o.pin && sent[0]?._id) await vof.pin(o.channel, sent[0]._id);
  out.log(`Posted ${sent.length} message(s) to ${o.channel}${o.pin ? ' and pinned the first' : ''}.`);
  return 0;
}

const isMain = (() => { try { return realpathSync(process.argv[1]) === fileURLToPath(import.meta.url); } catch { return false; } })();
if (isMain) {
  main().then(code => process.exit(code), e => {
    console.error(e instanceof VofError ? e.message : e.stack);
    process.exit(1);
  });
}
