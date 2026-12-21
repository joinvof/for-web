/**
 * MarkZ Daily Links → VOF auto-poster  (v2: posts to chat.joinvof.com instead of Telegram)
 * ---------------------------------------------------------------------------------------
 * Finds Mark's daily links emails in Gmail, pulls the links out (same parsing as the
 * Telegram version), adds that day's YouTube show, and posts to the 🔗 Daily Links
 * channel of the MarkZ VOF server through the VOF bot API.
 *
 * Quick start: run checkSetup() once, then goLive(). That's it.
 *
 * Functions you run by hand (pick from the dropdown in the editor, then ▶ Run):
 *   goLive()          – one button: checks setup, starts the 15-min watcher, posts the backlog since Dec 1.
 *   checkSetup()      – checks the bot token, the server and the Daily Links channel. Posts nothing.
 *   testLatest()      – builds the post for Mark's newest email and prints it in the log. Posts nothing.
 *   postLatest()      – posts Mark's newest email to Daily Links now (skips it if already posted).
 *   installTriggers() – goes live: checks every 15 min and posts each new email once.
 *   dryRunBackfill()  – lists the backlog since BACKFILL_SINCE in the log. Posts nothing.
 *   startBackfill()   – posts the backlog, oldest first, paced. stopBackfill() stops it.
 *   retryErrors()     – re-tries emails that failed (label "VOF-Error").
 *   undoPosts()       – stops the backfill, deletes every message this bot posted in Daily Links and
 *                       forgets what was posted, so startBackfill() can redo it all cleanly.
 *   uninstall()       – removes all triggers.
 *
 * Bot token lives in Project Settings → Script properties → VOF_BOT_TOKEN (never in this file).
 */

// ============================ CONFIG ============================
const CONFIG = {
  // ---- VOF ----
  VOF_API: 'https://chat.joinvof.com/api',
  VOF_SERVER_ID: '01MA15BH5YSRENYH3VDMBNZ1YG',  // MarkZ VOF
  VOF_CHANNEL_NAME: 'Daily Links',               // found by name; or paste the ID below
  VOF_CHANNEL_ID: '',
  ALERT_CHANNEL_NAME: '',   // optional staff-only channel for error alerts (alerts always go by email too)
  MSG_LIMIT: 5900,          // bytes; VOF's message_length is raised to 6000 in Revolt.toml so a post fits in one message

  // ---- Gmail ----
  SENDER_FILTER: 'theoriginalmarkz@gmail.com',
  SUBJECT_INCLUDE: /(^\s*(mon|tue|wed|thu|fri|sat|sun)[a-z]*\.?\b|\blinks?\b)/i,
  SUBJECT_EXCLUDE: /(reset intelligence|^\s*(fwd?|fw|re)\s*:)/i,
  POSTED_LABEL: 'VOF-Posted',
  ERROR_LABEL: 'VOF-Error',

  // Backlog cutoff for dryRunBackfill/startBackfill (Eastern). The live watcher only posts
  // emails that arrive after installTriggers() was run.
  BACKFILL_SINCE: '2026-12-01 00:00',

  ADMIN_EMAIL: '',             // blank = the Google account running this script
  TIMEZONE: 'America/New_York',

  // ---- YouTube ----
  YOUTUBE_CHANNEL_ID: 'UCxsNlGBU5SGtk7gjzC5rpXw',
  MORNING_SHOW: /coffee with markz/i,
  EVENING_SHOW: /(evening news|q\s*(and|&)\s*a|whiskey)/i,
  VIDEO_WAIT_HOURS: 3,

  MIN_LINKS: 3,

  BACKFILL_DELAY_SEC: 60,
  BACKFILL_PER_RUN: 4,
  BACKFILL_EVERY_MIN: 30,

  EXCLUDE_TITLE: /(unsubscribe|view (this )?(email|it|message)? ?(in|on) (your )?(browser|web|online)|manage (your )?(preferences|subscription)|update (your )?(preferences|profile)|email preferences|privacy policy|terms of (use|service)|forward to a friend|powered by)/i,
  EXCLUDE_URL: /(unsubscribe|optout|opt-out|list-manage\.com\/(profile|unsubscribe)|\/preferences|^mailto:)/i,
};

// Article links are written [title](<url>) so VOF doesn't build a preview card for each one.
// Only the video link (plain [title](url)) gets a preview, like the YouTube card on Telegram.
const FOOTER_MD =
  '\n📌 **Reminder:**\n' +
  '– Mark and staff will NEVER DM you for money or private info.\n' +
  '– Always check updates directly at [themarkzshow.com](<https://themarkzshow.com>).\n' +
  '\n✨ **Stay informed. Stay free.**';

const STATE = 'vof_'; // script-property prefix for "already posted to VOF" (Telegram's done_ keys are ignored)

// ======================= SCHEDULED ENTRY POINTS =======================

/** Runs every 15 min. Posts new daily emails that arrived after installTriggers() was run. */
function processNew() {
  guarded_('processNew', () => {
    const liveAfter = Number(props_().getProperty('VOF_LIVE_AFTER') || 0);
    if (!liveAfter) { console.log('Not live yet: run installTriggers() to start posting.'); return; }
    if (ScriptApp.getProjectTriggers().some(t => t.getHandlerFunction() === 'backfillTick')) {
      console.log('Backfill in progress: new emails will post after the backlog, in order.');
      return;
    }
    const pending = getPending_(liveAfter);
    const started = Date.now();
    pending.forEach((p, i) => {
      if (Date.now() - started > 4.5 * 60 * 1000) return;
      if (i > 0) Utilities.sleep(20 * 1000);
      processMessage_(p, { waitForVideo: true });
    });
  });
}

function backfillTick() {
  guarded_('backfillTick', () => {
    const pending = getPending_(sinceMs_());
    if (!pending.length) {
      deleteTriggers_('backfillTick');
      const s = JSON.parse(props_().getProperty('BACKFILL_STATS') || '{"ok":0,"err":0}');
      props_().deleteProperty('BACKFILL_STATS');
      notify_('Backfill complete', `${s.ok} posted, ${s.err} errors.`);
      return;
    }
    const stats = JSON.parse(props_().getProperty('BACKFILL_STATS') || '{"ok":0,"err":0}');
    const started = Date.now();
    for (let i = 0; i < Math.min(CONFIG.BACKFILL_PER_RUN, pending.length); i++) {
      if (Date.now() - started > 4.5 * 60 * 1000) break;
      if (i > 0) Utilities.sleep(CONFIG.BACKFILL_DELAY_SEC * 1000);
      const r = processMessage_(pending[i], {});
      if (r === 'ok' || r === 'partial') stats.ok++; else if (r === 'error') stats.err++;
    }
    props_().setProperty('BACKFILL_STATS', JSON.stringify(stats));
  });
}

// ======================= MANUAL ENTRY POINTS =======================

function checkSetup() {
  const me = vofCall_('get', '/users/@me');
  if (!me.ok) throw new Error(`VOF rejected the bot token (${me.status}): ${me.text}`);
  if (!me.json.bot) throw new Error(`VOF_BOT_TOKEN belongs to "${me.json.username}", which is not a bot.`);
  const server = vofCall_('get', `/servers/${CONFIG.VOF_SERVER_ID}`);
  if (!server.ok) throw new Error(`The bot can't see the MarkZ VOF server (${server.status}). Invite the bot to the server first.`);
  const ch = channel_();
  const lines = [
    `✅ Bot: ${me.json.username}#${me.json.discriminator}`,
    `✅ Server: ${server.json.name}`,
    `✅ Channel: ${ch.name} (${ch.id})`,
    CONFIG.ALERT_CHANNEL_NAME ? `✅ Alerts channel: ${alertChannel_().name}` : 'Alerts: email only',
    'Posting permission is only proven by a real post: run postLatest() next.',
  ];
  console.log(lines.join('\n'));
}

/** Builds the post for the newest email and prints it. Posts nothing, marks nothing. */
function testLatest() {
  const p = latest_();
  const parsed = withVideo_(extract_(p.msg.getBody(), p.msg.getPlainBody()), p.msg);
  console.log(describe_(p.msg, parsed));
  validate_(parsed);
  buildMessages_(parsed, p.msg.getDate(), p.msg.getSubject()).forEach((t, i, all) =>
    console.log(`----- message ${i + 1} of ${all.length} (${bytes_(t)} bytes) -----\n${t}`));
}

/** Posts the newest email to Daily Links now. Safe to re-run: an email already posted is skipped. */
function postLatest() {
  const p = latest_();
  const done = props_().getProperty(STATE + p.msg.getId());
  if (done === 'ok' || done === 'partial') { console.log('Already posted: ' + describe_(p.msg, null)); return; }
  if (done === 'err') props_().deleteProperty(STATE + p.msg.getId());
  const r = processMessage_(p, {});
  console.log(`Result: ${r}  ${describe_(p.msg, null)}`);
}

/** One button: checks everything, starts the 15-min watcher, and posts the backlog since BACKFILL_SINCE
 *  oldest first (new emails wait until the backlog is done, so everything stays in date order). */
function goLive() {
  installTriggers();
  startBackfill();
  console.log(`Posting older emails since ${CONFIG.BACKFILL_SINCE}, 4 every 30 min, then new ones as they arrive. ` +
    `You'll get an email when the backlog is done. If Google's daily Gmail limit is used up, it simply starts once it resets.`);
}

function installTriggers() {
  checkSetup();
  if (!props_().getProperty('VOF_LIVE_AFTER')) props_().setProperty('VOF_LIVE_AFTER', String(Date.now()));
  deleteTriggers_('processNew');
  ScriptApp.newTrigger('processNew').timeBased().everyMinutes(15).create();
  const since = new Date(Number(props_().getProperty('VOF_LIVE_AFTER')));
  console.log(`✅ Live. Checking Gmail every 15 min; emails from Mark received after ${fmt_(since, 'MMM d h:mm a')} post to VOF Daily Links.`);
}

function dryRunBackfill() {
  const pending = getPending_(sinceMs_());
  let good = 0;
  const lines = pending.map(p => {
    try {
      const parsed = withVideo_(extract_(p.msg.getBody(), p.msg.getPlainBody()), p.msg);
      validate_(parsed); good++;
      const n = buildMessages_(parsed, p.msg.getDate(), p.msg.getSubject()).length;
      return `${fmt_(p.msg.getDate(), 'MMM d h:mm a')} "${p.msg.getSubject()}": ${parsed.links.length} links` +
        `${parsed.youtube ? ' + video' : ''}, ${n} message(s)`;
    } catch (e) {
      return `${fmt_(p.msg.getDate(), 'MMM d h:mm a')} "${p.msg.getSubject()}": ❌ ${e.message}`;
    }
  });
  console.log(`Backfill dry run: ${pending.length} pending since ${CONFIG.BACKFILL_SINCE} ` +
    `(${good} OK, ${pending.length - good} would fail)\n\n` + (lines.join('\n') || '(nothing pending)'));
}

function startBackfill() {
  deleteTriggers_('backfillTick');
  props_().setProperty('BACKFILL_STATS', '{"ok":0,"err":0}');
  ScriptApp.newTrigger('backfillTick').timeBased().everyMinutes(CONFIG.BACKFILL_EVERY_MIN).create();
  console.log('Backfill started, oldest first.');
  backfillTick();
}

function stopBackfill() {
  deleteTriggers_('backfillTick');
  console.log('Backfill stopped. Run startBackfill() to resume where it left off.');
}

function retryErrors() {
  const keys = props_().getKeys().filter(k => k.indexOf(STATE) === 0 && props_().getProperty(k) === 'err');
  const retry = [];
  keys.forEach(k => {
    props_().deleteProperty(k);
    try {
      const m = wrap_(gmail_().Users.Messages.get('me', k.slice(STATE.length), { format: 'full' }));
      retry.push({ msg: m, thread: threadOf_(m) });
    } catch (e) { console.warn('Email no longer there: ' + k); }
  });
  const errLabel = labelId_(CONFIG.ERROR_LABEL, false);
  retry.sort((a, b) => a.msg.getDate() - b.msg.getDate());
  retry.forEach((p, i) => {
    if (errLabel) p.thread.removeLabel(errLabel);
    if (i) Utilities.sleep(CONFIG.BACKFILL_DELAY_SEC * 1000);
    processMessage_(p, {});
  });
  console.log(`Retried ${retry.length} email(s).`);
}

/** Stops the backfill, deletes all of this bot's messages in Daily Links, and clears the "posted" records. */
function undoPosts() {
  deleteTriggers_('backfillTick');
  const me = vofCall_('get', '/users/@me');
  if (!me.ok) throw new Error(`VOF rejected the bot token (${me.status})`);
  const ch = channel_().id;
  let deleted = 0;
  for (let round = 0; round < 10; round++) {
    const r = vofCall_('get', `/channels/${ch}/messages?limit=100`);
    if (!r.ok) throw new Error(`Couldn't read Daily Links (${r.status}): ${r.text}`);
    const mine = (Array.isArray(r.json) ? r.json : (r.json.messages || [])).filter(m => m.author === me.json._id);
    if (!mine.length) break;
    mine.forEach(m => {
      for (let attempt = 0; attempt < 6; attempt++) {
        const d = vofCall_('delete', `/channels/${ch}/messages/${m._id}`);
        if (d.ok || d.status === 404) { deleted++; break; }
        if (d.status === 429) { Utilities.sleep(((d.json && d.json.retry_after) || 3000) + 300); continue; }
        throw new Error(`Couldn't delete a message (${d.status}): ${d.text}`);
      }
      Utilities.sleep(250);
    });
  }
  const keys = props_().getKeys().filter(k => k.indexOf(STATE) === 0);
  keys.forEach(k => props_().deleteProperty(k));
  props_().deleteProperty('BACKFILL_STATS');
  props_().setProperty('POST_GEN', String(Date.now()));
  console.log(`Deleted ${deleted} bot message(s) and cleared ${keys.length} posted record(s). Run startBackfill() to post again.`);
}

function uninstall() {
  deleteTriggers_('processNew');
  deleteTriggers_('backfillTick');
  console.log('All triggers removed.');
}

// ======================= CORE =======================

/** Returns 'ok' | 'partial' | 'error' | 'wait'. */
function processMessage_(p, opts) {
  const m = p.msg;
  let parsed;
  try {
    parsed = extract_(m.getBody(), m.getPlainBody());
    validate_(parsed);
  } catch (e) {
    return failed_(p, 'Parse failed, nothing was posted', e);
  }

  if (!parsed.youtube) parsed.youtube = markzVideo_(parsed);
  if (!parsed.youtube) {
    const v = findVideo_(m.getSubject(), m.getDate());
    const ageHrs = (Date.now() - m.getDate().getTime()) / 3600000;
    if (!v.preferred && opts.waitForVideo && ageHrs < CONFIG.VIDEO_WAIT_HOURS) {
      console.log(`Waiting for today's video before posting "${m.getSubject()}" (${ageHrs.toFixed(1)}h old).`);
      return 'wait';
    }
    parsed.youtube = v.url;
  }

  const parts = buildMessages_(parsed, m.getDate(), m.getSubject());
  const channelId = channel_().id;
  let sent = 0;
  try {
    parts.forEach((text, i) => {
      if (i > 0) Utilities.sleep(2000);
      // POST_GEN changes on every undoPosts(): VOF refuses a reused Idempotency-Key (409) for a while.
      vofSend_(channelId, text, `dl-${m.getId()}-${i}-${props_().getProperty('POST_GEN') || '1'}`);
      sent++;
    });
  } catch (e) {
    if (sent === 0) return failed_(p, 'VOF rejected the post, nothing was posted', e);
    markDone_(p, 'partial');
    notify_('Daily Links only partly posted',
      `${describe_(m, parsed)}\nPosted ${sent} of ${parts.length} message parts, then: ${e.message}\n` +
      `Marked as processed so it won't double-post. Post the rest by hand if needed.`);
    return 'partial';
  }
  markDone_(p, 'ok');
  console.log('Posted: ' + describe_(m, parsed));
  return 'ok';
}

function failed_(p, headline, err) {
  props_().setProperty(STATE + p.msg.getId(), 'err');
  p.thread.addLabel(getOrCreateLabel_(CONFIG.ERROR_LABEL));
  notify_(headline, `${describe_(p.msg, null)}\nReason: ${err.message}\n\n` +
    `The email got the "${CONFIG.ERROR_LABEL}" label. Fix the cause and run retryErrors().`);
  return 'error';
}

function markDone_(p, status) {
  props_().setProperty(STATE + p.msg.getId(), status);
  p.thread.addLabel(getOrCreateLabel_(CONFIG.POSTED_LABEL));
}

// ======================= GMAIL =======================
// Uses the Gmail API advanced service (Services → Gmail API), not GmailApp. Its limits are far higher than
// GmailApp's daily "Service invoked too many times for one day: gmail" quota that stopped the old bot.

function gmail_() {
  if (typeof Gmail === 'undefined') {
    throw new Error('Turn on the Gmail API service: in the editor, click + next to Services, pick "Gmail API", click Add.');
  }
  return Gmail;
}

/** Mark's qualifying emails since `sinceMs`, oldest first. `skipDone` skips already-handled ones before
 *  downloading them. Uses a dated Gmail search, so old mail is never scanned and no label/filter is needed. */
function getAllQualifying_(sinceMs, skipDone) {
  const afterDay = fmt_(new Date(sinceMs - 86400000), 'yyyy/MM/dd'); // a day early; exact cutoff below
  const q = `from:(${CONFIG.SENDER_FILTER}) after:${afterDay} -in:trash -in:spam`;
  const ids = [];
  let pageToken;
  do {
    const r = gmail_().Users.Messages.list('me', { q: q, maxResults: 100, pageToken: pageToken });
    (r.messages || []).forEach(m => ids.push(m.id));
    pageToken = r.nextPageToken;
  } while (pageToken && ids.length < 500);
  const out = [];
  ids.forEach(id => {
    if (skipDone && props_().getProperty(STATE + id)) return;
    const m = wrap_(gmail_().Users.Messages.get('me', id, { format: 'full' }));
    if (m.getDate().getTime() >= sinceMs && qualifies_(m)) out.push({ msg: m, thread: threadOf_(m) });
  });
  out.sort((a, b) => a.msg.getDate() - b.msg.getDate());
  return out;
}

function getPending_(sinceMs) {
  return getAllQualifying_(sinceMs, true);
}

function latest_() {
  const items = getAllQualifying_(Date.now() - 14 * 86400000, false);
  if (!items.length) throw new Error('No daily links email from Mark in the last 14 days.');
  return items[items.length - 1];
}

/** Gives a Gmail API message the same methods the rest of the script uses (getSubject, getBody, ...). */
function wrap_(raw) {
  const h = {};
  ((raw.payload && raw.payload.headers) || []).forEach(x => { h[x.name.toLowerCase()] = x.value; });
  let html = '', plain = '';
  const walk = part => {
    if (!part) return;
    const type = (part.mimeType || '').toLowerCase();
    if (part.body && part.body.data && !part.filename) {
      const text = decodeBody_(part.body.data);
      if (type === 'text/html' && !html) html = text;
      else if (type === 'text/plain' && !plain) plain = text;
    }
    (part.parts || []).forEach(walk);
  };
  walk(raw.payload);
  const date = new Date(Number(raw.internalDate));
  const labels = raw.labelIds || [];
  return {
    getId: () => raw.id,
    threadId: raw.threadId,
    getDate: () => date,
    getSubject: () => h.subject || '',
    getFrom: () => h.from || '',
    getBody: () => html,
    getPlainBody: () => plain,
    isInTrash: () => labels.indexOf('TRASH') !== -1,
    getThread: () => ({ getPermalink: () => 'https://mail.google.com/mail/#all/' + raw.threadId }),
  };
}

/** Apps Script hands the Gmail API body back either as bytes or as a base64 string (URL-safe, maybe
 *  unpadded). Handle both. */
function decodeBody_(data) {
  if (Array.isArray(data) || (data && typeof data !== 'string' && data.length !== undefined)) {
    return Utilities.newBlob(data).getDataAsString('UTF-8');
  }
  let s = String(data).replace(/\s/g, '').replace(/-/g, '+').replace(/_/g, '/');
  while (s.length % 4) s += '=';
  return Utilities.newBlob(Utilities.base64Decode(s)).getDataAsString('UTF-8');
}

/** Label helpers for the audit trail. A labelling hiccup never blocks or repeats a post. */
function threadOf_(m) {
  const change = (key, labelId) => {
    if (!labelId) return;
    try { gmail_().Users.Threads.modify({ [key]: [labelId] }, 'me', m.threadId); }
    catch (e) { console.warn('Label change failed: ' + e.message); }
  };
  return { addLabel: id => change('addLabelIds', id), removeLabel: id => change('removeLabelIds', id) };
}

const LABEL_IDS_ = {};
function labelId_(name, create) {
  if (LABEL_IDS_[name]) return LABEL_IDS_[name];
  try {
    const found = (gmail_().Users.Labels.list('me').labels || []).find(l => l.name === name);
    if (found) return (LABEL_IDS_[name] = found.id);
    if (create === false) return null;
    return (LABEL_IDS_[name] = gmail_().Users.Labels.create({ name: name }, 'me').id);
  } catch (e) { console.warn('Label lookup failed: ' + e.message); return null; }
}

function getOrCreateLabel_(name) { return labelId_(name, true); }

function qualifies_(m) {
  if (m.isInTrash()) return false;
  const subject = m.getSubject() || '';
  if (!CONFIG.SUBJECT_INCLUDE.test(subject) || CONFIG.SUBJECT_EXCLUDE.test(subject)) return false;
  return (m.getFrom() || '').toLowerCase().indexOf(CONFIG.SENDER_FILTER.toLowerCase()) !== -1;
}

function sinceMs_() {
  const m = CONFIG.BACKFILL_SINCE.match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{1,2}):(\d{2}))?$/);
  if (!m) throw new Error('BACKFILL_SINCE must look like 2026-11-19 or 2026-11-19 18:00');
  return new Date(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0)).getTime();
}


// ======================= PARSING (unchanged from the Telegram version) =======================

function extract_(html, plain) {
  let links = [];
  const anchorRe = /<a\s+[^>]*href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = anchorRe.exec(html || '')) !== null) {
    links.push({ url: decodeEntities_(m[1]).trim(), title: cleanTitle_(m[2].replace(/<[^>]+>/g, ' ')) });
  }

  if (!links.some(isKeeper_) && plain) {
    const lines = plain.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    for (let i = 0; i < lines.length; i++) {
      const angle = lines[i].match(/^(.+?)\s*<(https?:\/\/[^>]+)>/);
      if (angle) { links.push({ title: cleanTitle_(angle[1]), url: angle[2].trim() }); continue; }
      if (/^https?:\/\//.test(lines[i]) && i > 0 && !/^https?:\/\//.test(lines[i - 1])) {
        links.push({ title: cleanTitle_(lines[i - 1]), url: lines[i] });
      }
    }
  }

  // Every YouTube link in the email. Only a video from Mark's own channel becomes "today's video"
  // (decided in markzVideo_); other channels' videos stay in the list as ordinary links.
  const ytRe = /^https?:\/\/(www\.|m\.)?(youtube\.com\/(watch|live|shorts)|youtu\.be\/)/i;
  const ytUrls = links.filter(l => ytRe.test(l.url)).map(l => l.url);
  const bareRe = /https?:\/\/(www\.|m\.)?(youtube\.com\/(watch\?v=|live\/|shorts\/)|youtu\.be\/)[\w\-?=&;%.]+/gi;
  (((plain || '') + ' ' + (html || '')).match(bareRe) || []).forEach(u => ytUrls.push(decodeEntities_(u)));

  const seen = {};
  links = links.filter(l => {
    if (!isKeeper_(l) || seen[l.url]) return false;
    seen[l.url] = true;
    return true;
  });
  const youtube = '';
  return { links: links, youtube: youtube, ytUrls: ytUrls };
}

function isKeeper_(l) {
  return /^https?:\/\//i.test(l.url) && l.title.length > 5 &&
    !CONFIG.EXCLUDE_TITLE.test(l.title) && !CONFIG.EXCLUDE_URL.test(l.url);
}

function validate_(parsed) {
  if (parsed.links.length < CONFIG.MIN_LINKS) {
    throw new Error(`Only ${parsed.links.length} link(s) found (minimum ${CONFIG.MIN_LINKS}): email format may have changed.`);
  }
  const garbled = parsed.links.find(l => /Ã.|Â.|â€|�/.test(l.title));
  if (garbled) throw new Error(`Garbled characters in a title: "${garbled.title}"`);
}

function cleanTitle_(s) {
  return fixMojibake_(decodeEntities_(s)).replace(/\s+/g, ' ').trim()
    .replace(/^\(\d+\)\s+/, '');
}

function decodeEntities_(s) {
  const named = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: '’', lsquo: '‘',
    rdquo: '”', ldquo: '“', ndash: '–', mdash: '—', hellip: '…', raquo: '»', laquo: '«', bull: '•', middot: '·' };
  return String(s)
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(parseInt(d, 10)))
    .replace(/&([a-z]+);/gi, (all, n) => (named[n.toLowerCase()] !== undefined ? named[n.toLowerCase()] : all));
}

function fixMojibake_(s) {
  if (!/[ÂÃâ]/.test(s)) return s;
  const cp1252 = { 0x20AC: 0x80, 0x201A: 0x82, 0x0192: 0x83, 0x201E: 0x84, 0x2026: 0x85, 0x2020: 0x86, 0x2021: 0x87,
    0x02C6: 0x88, 0x2030: 0x89, 0x0160: 0x8A, 0x2039: 0x8B, 0x0152: 0x8C, 0x017D: 0x8E, 0x2018: 0x91, 0x2019: 0x92,
    0x201C: 0x93, 0x201D: 0x94, 0x2022: 0x95, 0x2013: 0x96, 0x2014: 0x97, 0x02DC: 0x98, 0x2122: 0x99, 0x0161: 0x9A,
    0x203A: 0x9B, 0x0153: 0x9C, 0x017E: 0x9E, 0x0178: 0x9F };
  const bytes = [];
  for (const ch of s) {
    const c = ch.codePointAt(0);
    if (c < 256) bytes.push(c);
    else if (cp1252[c] !== undefined) bytes.push(cp1252[c]);
    else return s;
  }
  const out = utf8Decode_(bytes);
  return out === null ? s : out;
}

function utf8Decode_(bytes) {
  let out = '', i = 0;
  while (i < bytes.length) {
    const b = bytes[i];
    let cp, n;
    if (b < 0x80) { cp = b; n = 0; }
    else if ((b & 0xE0) === 0xC0) { cp = b & 0x1F; n = 1; }
    else if ((b & 0xF0) === 0xE0) { cp = b & 0x0F; n = 2; }
    else if ((b & 0xF8) === 0xF0) { cp = b & 0x07; n = 3; }
    else return null;
    for (let k = 1; k <= n; k++) {
      const c = bytes[i + k];
      if (c === undefined || (c & 0xC0) !== 0x80) return null;
      cp = (cp << 6) | (c & 0x3F);
    }
    out += String.fromCodePoint(cp);
    i += n + 1;
  }
  return out;
}

// ======================= FORMATTING (VOF Markdown) =======================

/** One or more VOF messages, split under MSG_LIMIT. Same layout as the Telegram post. */
function buildMessages_(parsed, date, subject) {
  const dl = fmt_(postDate_(subject || '', date), 'MMM d');
  const period = periodFor_(subject || '', date);

  let header = `📰 **Daily Update — ${dl} (${period})**\n\n`;
  if (parsed.youtube) {
    header += `▶️ **Watch today's video:**\n`;
    header += `➡️ [Daily Video for ${dl}](${mdUrl_(parsed.youtube)})\n\n`;
  }
  header += `🔗 **Daily Links**\n`;
  const lines = parsed.links.map(l => `– [${mdText_(clip_(l.title, 300))}](<${mdUrl_(l.url)}>)\n`);

  const parts = [];
  let cur = header;
  // Every part keeps room for the footer, so the last part always takes it (no footer-only message).
  const room = CONFIG.MSG_LIMIT - bytes_(FOOTER_MD);
  lines.forEach(line => {
    if (bytes_(cur + line) > room) {
      parts.push(cur.replace(/\n+$/, ''));
      cur = `🔗 **Daily Links (cont.)**\n`;
    }
    cur += line;
  });
  parts.push((cur + FOOTER_MD).replace(/^\n+/, ''));
  return parts;
}

/** Escape characters that VOF's Markdown would treat as formatting ($ = math, || = spoiler, < = mentions). */
function mdText_(s) { return String(s).replace(/([\\`*_~|$<>\[\]])/g, '\\$1'); }
function mdUrl_(u) { return String(u).replace(/[<>\s()]/g, c => encodeURIComponent(c)); }
/** UTF-8 byte length (the server's limit is in bytes: emojis are 4, dashes and curly quotes 3). */
function bytes_(s) { return unescape(encodeURIComponent(s)).length; }
function clip_(s, n) { return s.length > n ? s.slice(0, n - 1) + '…' : s; }

function periodFor_(subject, date) {
  if (/\b(am|morning)\b/i.test(subject)) return 'Morning';
  if (/\bafternoon\b/i.test(subject)) return 'Afternoon';
  if (/\b(pm|evening|night)\b/i.test(subject)) return 'Evening';
  // Mark's subjects: "am links" = morning, "PM links" = evening, plain "links" = his midday/afternoon post
  // (often sent after 5 PM, so the clock alone would call it Evening and clash with the PM email).
  return Number(fmt_(date, 'H')) < 12 ? 'Morning' : 'Afternoon';
}

function postDate_(subject, date) {
  const days = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
  const m = subject.match(/^\s*(mon|tue|wed|thu|fri|sat|sun)/i);
  if (!m) return date;
  const want = days.indexOf(m[1].toLowerCase()) + 1;
  for (let back = 0; back < 7; back++) {
    const d = new Date(date.getTime() - back * 86400000);
    if (Number(fmt_(d, 'u')) === want) return d;
  }
  return date;
}

function fmt_(d, pattern) { return Utilities.formatDate(d, CONFIG.TIMEZONE, pattern); }

function describe_(m, parsed) {
  return `Email: "${m.getSubject()}" (${fmt_(m.getDate(), 'MMM d h:mm a')})` +
    (parsed ? `: ${parsed.links.length} links${parsed.youtube ? ' + video' : ''}` : '') +
    `\n${m.getThread().getPermalink()}`;
}

// ======================= YOUTUBE (unchanged) =======================

let VIDEOS_CACHE_ = null;

function videos_() {
  if (VIDEOS_CACHE_) return VIDEOS_CACHE_;
  const list = [], seen = {};
  const add = (id, title) => { if (id && !seen[id]) { seen[id] = true; list.push({ id: id, title: decodeEntities_(title) }); } };

  try {
    const xml = UrlFetchApp.fetch('https://www.youtube.com/feeds/videos.xml?channel_id=' + CONFIG.YOUTUBE_CHANNEL_ID,
      { muteHttpExceptions: true }).getContentText();
    (xml.match(/<entry>[\s\S]*?<\/entry>/g) || []).forEach(e => {
      const id = (e.match(/<yt:videoId>([^<]+)</) || [])[1], title = (e.match(/<title>([^<]*)</) || [])[1];
      add(id, title || '');
    });
  } catch (e) { console.warn('YouTube RSS failed: ' + e.message); }

  if (typeof YouTube !== 'undefined') {
    try {
      const playlistId = 'UU' + CONFIG.YOUTUBE_CHANNEL_ID.slice(2);
      const stop = sinceMs_() - 3 * 86400000;
      let token;
      for (let page = 0; page < 20; page++) {
        const r = YouTube.PlaylistItems.list('snippet', { playlistId: playlistId, maxResults: 50, pageToken: token });
        let reachedEnd = false;
        (r.items || []).forEach(it => {
          add(it.snippet.resourceId && it.snippet.resourceId.videoId, it.snippet.title || '');
          if (new Date(it.snippet.publishedAt).getTime() < stop) reachedEnd = true;
        });
        token = r.nextPageToken;
        if (!token || reachedEnd) break;
      }
    } catch (e) { console.warn('YouTube API lookup failed (older videos may be missing): ' + e.message); }
  }
  return (VIDEOS_CACHE_ = list);
}

function findVideo_(subject, sentDate) {
  const day = postDate_(subject || '', sentDate);
  const mm = fmt_(day, 'MM'), dd = fmt_(day, 'dd'), yyyy = fmt_(day, 'yyyy');
  const dateRe = new RegExp('(^|\\D)0?' + Number(mm) + '/0?' + Number(dd) + '/(' + yyyy + '|' + yyyy.slice(2) + ')(\\D|$)');
  const sameDay = videos_().filter(v => dateRe.test(v.title));
  const period = periodFor_(subject || '', sentDate);
  const want = period === 'Morning' ? CONFIG.MORNING_SHOW : period === 'Evening' ? CONFIG.EVENING_SHOW : null;
  const best = want ? sameDay.find(v => want.test(v.title)) : sameDay[0];
  const pick = best || sameDay[0];
  return { url: pick ? 'https://www.youtube.com/watch?v=' + pick.id : '', title: pick ? pick.title : '', preferred: !!best };
}

function withVideo_(parsed, m) {
  if (!parsed.youtube) parsed.youtube = markzVideo_(parsed) || findVideo_(m.getSubject(), m.getDate()).url;
  return parsed;
}

/** YouTube video id from a watch / live / shorts / youtu.be URL. */
function ytId_(url) {
  const r = String(url).match(/(?:[?&]v=|youtu\.be\/|\/(?:live|shorts)\/)([\w-]{11})/);
  return r ? r[1] : '';
}

/**
 * If the email links one of Mark's own videos, use it as today's video and drop it from the list.
 * Links to other channels' videos (news clips Mark shares) are left alone as ordinary links.
 */
function markzVideo_(parsed) {
  const mine = {};
  videos_().forEach(v => { mine[v.id] = true; });
  const hit = (parsed.ytUrls || []).find(u => mine[ytId_(u)]);
  if (!hit) return '';
  const id = ytId_(hit);
  parsed.links = parsed.links.filter(l => ytId_(l.url) !== id);
  return 'https://www.youtube.com/watch?v=' + id;
}

// ======================= VOF API =======================

function vofToken_() {
  const t = props_().getProperty('VOF_BOT_TOKEN');
  if (!t) throw new Error('Missing script property VOF_BOT_TOKEN (Project Settings → Script properties).');
  return t;
}

/** Returns {ok, status, json, text}. Never throws on HTTP errors. */
function vofCall_(method, path, body, extraHeaders) {
  const headers = Object.assign({ 'x-bot-token': vofToken_() }, extraHeaders || {});
  const opts = { method: method, headers: headers, muteHttpExceptions: true };
  if (body !== undefined) { opts.contentType = 'application/json'; opts.payload = JSON.stringify(body); }
  let res;
  try { res = UrlFetchApp.fetch(CONFIG.VOF_API + path, opts); }
  catch (e) { return { ok: false, status: 0, json: null, text: 'Network error: ' + e.message }; }
  const text = res.getContentText();
  let json = null;
  try { json = JSON.parse(text); } catch (e) { /* not JSON */ }
  const status = res.getResponseCode();
  return { ok: status >= 200 && status < 300, status: status, json: json, text: text.slice(0, 500) };
}

/** Sends one message. The idempotency key stops a retried request from double-posting.
 *  Waits out 429 rate limits; throws on anything else. */
function vofSend_(channelId, content, key) {
  for (let attempt = 1; attempt <= 6; attempt++) {
    const r = vofCall_('post', `/channels/${channelId}/messages`, { content: content }, { 'Idempotency-Key': key });
    if (r.ok) return r.json;
    if (r.status === 429) {
      const waitMs = (r.json && r.json.retry_after) || 5000;
      if (waitMs > 90000) throw new Error(`VOF rate limit: retry after ${Math.round(waitMs / 1000)}s`);
      Utilities.sleep(waitMs + 500);
      continue;
    }
    if ((r.status === 0 || r.status >= 500) && attempt < 3) { Utilities.sleep(5000); continue; }
    if (r.status === 403 || (r.json && r.json.type === 'MissingPermission')) {
      throw new Error(`VOF ${r.status}: the bot isn't allowed to post in Daily Links. Give its role "Send Messages" ` +
        `on that channel. (${r.text})`);
    }
    throw new Error(`VOF ${r.status}: ${r.text}`);
  }
  throw new Error('VOF kept rate-limiting after 6 attempts');
}

/** The Daily Links channel {id, name}. Looked up by name once, then cached. */
function channel_() {
  return findChannel_(CONFIG.VOF_CHANNEL_ID, CONFIG.VOF_CHANNEL_NAME, 'CHAN_DAILY');
}
function alertChannel_() {
  return findChannel_('', CONFIG.ALERT_CHANNEL_NAME, 'CHAN_ALERT');
}

function findChannel_(id, name, cacheKey) {
  if (id) return { id: id, name: name || id };
  const cached = props_().getProperty(cacheKey);
  if (cached) { const c = JSON.parse(cached); if (c.match === name) return c; }
  const server = vofCall_('get', `/servers/${CONFIG.VOF_SERVER_ID}`);
  if (!server.ok) throw new Error(`Can't read the VOF server (${server.status}). Is the bot in the server? ${server.text}`);
  const want = name.toLowerCase();
  for (const cid of server.json.channels || []) {
    const ch = vofCall_('get', `/channels/${cid}`);
    if (ch.ok && ch.json.name && ch.json.name.toLowerCase().indexOf(want) !== -1) {
      const c = { id: cid, name: ch.json.name, match: name };
      props_().setProperty(cacheKey, JSON.stringify(c));
      return c;
    }
  }
  throw new Error(`No channel named like "${name}" that the bot can see in the MarkZ VOF server.`);
}

/** Error alert: email, plus the optional VOF staff channel. Either failing doesn't stop the other. */
function notify_(subject, body) {
  console.error(subject + '\n' + body);
  try {
    MailApp.sendEmail(CONFIG.ADMIN_EMAIL || Session.getEffectiveUser().getEmail(),
      `[MarkZ Daily Links] ${subject}`, body);
  } catch (e) { console.warn(e); }
  if (CONFIG.ALERT_CHANNEL_NAME) {
    try {
      vofCall_('post', `/channels/${alertChannel_().id}/messages`,
        { content: ('⚠️ **Daily Links bot: ' + mdText_(subject) + '**\n```\n' + body.replace(/```/g, "'''") + '\n```').slice(0, 1990) });
    } catch (e) { console.warn(e); }
  }
}

// ======================= PLUMBING =======================

function props_() { return PropertiesService.getScriptProperties(); }

function deleteTriggers_(fn) {
  ScriptApp.getProjectTriggers().forEach(t => { if (t.getHandlerFunction() === fn) ScriptApp.deleteTrigger(t); });
}

/** One run at a time; the same crash alerts at most once every 6 hours. */
function guarded_(name, fn) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) { console.log(name + ': another run is in progress, skipping.'); return; }
  try {
    fn();
  } catch (e) {
    if (/too many times for one day/i.test(String(e.message))) {
      // Google's daily quota (Gmail or mail): nothing is lost, the next run after the reset carries on.
      console.warn(`${name}: Google daily limit reached, will retry automatically after it resets. (${e.message})`);
      return;
    }
    const key = 'lasterr_' + name, sig = String(e.message).slice(0, 200);
    const last = JSON.parse(props_().getProperty(key) || '{}');
    if (last.sig !== sig || Date.now() - (last.at || 0) > 6 * 3600 * 1000) {
      notify_(`${name} crashed`, `${e.message}\n\n${e.stack || ''}`);
      props_().setProperty(key, JSON.stringify({ sig: sig, at: Date.now() }));
    }
    throw e;
  } finally {
    lock.releaseLock();
  }
}
