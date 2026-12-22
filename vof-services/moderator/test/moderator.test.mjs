import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { loadSettings } from '../config.mjs';
import { Events } from '../events.mjs';
import { check } from '../main.mjs';
import { Moderator, minutesText, parseMinutes } from '../moderator.mjs';
import { ModState } from '../state.mjs';
import { BadWords } from '../words.mjs';

const quiet = { info() {}, warn() {}, error() {} };
const S = 'SERVER';
const id = c => c.repeat(26);
const [BOT, ANN, BOB, CAT, MOD, OWNER] = ['B', 'A', '2', 'C', 'M', 'W'].map(id);
const T0 = Date.UTC(2026, 11, 22);
const OLD = new Date(T0 - 10 * 86400_000).toISOString();
const NEW = new Date(T0 - 3600_000).toISOString();
const LONG = 'Everyone should come and look at this amazing opportunity today';

const SERVER = {
  _id: S, name: 'MarkZ VOF', owner: OWNER, default_permissions: 0, channels: ['lounge', 'staff'],
  roles: {
    mod: { name: 'MODERATOR', rank: 1, permissions: { a: (1 << 8) + (1 << 23), d: 0 } }, // no Manage Channel
    guard: { name: 'VOF Guard', rank: 2, permissions: { a: 2 ** 39 + (1 << 0) + (1 << 8) + (1 << 20) + (1 << 21) + (1 << 22) + (1 << 23), d: 0 } },
    og: { name: '✈️ Telegram OG', rank: 3, permissions: { a: 0, d: 0 } },
    ver: { name: 'Verified', rank: 4, permissions: { a: 1 << 27, d: 0 } },
  },
};

function setup(env = {}, { fail = {}, messages = {}, recent = [], users = {} } = {}) {
  const calls = [], sent = [], timers = [];
  let clock = T0, n = 0;
  const vof = {
    calls, sent, token: 'T',
    async me() { return { _id: BOT, username: 'VOF_Guard', discriminator: '0001' }; },
    async request(method, path, body) {
      if (path === `/servers/${S}`) return SERVER;
      if (method === 'GET' && path.startsWith('/users/')) return { bot: path.endsWith(CAT) ? {} : undefined, ...users[path.split('/').at(-1)] };
      if (method === 'GET' && path.includes('/members/')) return { roles: path.endsWith(ANN) ? [] : ['guard'] };
      if (method === 'GET') return messages[path.split('/').at(-1)];
      calls.push({ method, path, body });
      if (fail[method]) throw Object.assign(new Error('nope'), fail[method]);
      return null;
    },
    async channelId(name) { return `<${name}>`; },
    async send(channel, msg) { sent.push({ channel, ...msg }); return [{ _id: `sent${++n}` }]; },
    async recent() { return recent; },
    async remove(channel, mid) { calls.push({ method: 'DELETE', path: `${channel}/${mid}` }); },
  };
  const settings = loadSettings({ VOF_SERVER_ID: S, ...env });
  const state = new ModState(null);
  const bot = new Moderator({ settings, vof, state, log: quiet, now: () => clock, setTimer: (fn, ms) => { timers.push({ fn, ms }); return timers.length; } });
  let mid = 0;
  const msg = (author, content, o = {}) => ({
    type: 'Message', _id: `m${++mid}`, channel: o.channel ?? 'lounge', author, content,
    user: { username: `user${author[0]}`, discriminator: '1234', ...o.user },
    member: { _id: { server: o.server ?? S, user: author }, joined_at: o.joined ?? OLD, roles: o.roles ?? [] },
    mentions: o.mentions, replies: o.replies, ...o.extra,
  });
  return {
    bot, vof, calls, sent, timers, state, settings, msg,
    tick(ms) { clock += ms; },
    async say(...a) { await bot.onEvent(msg(...a)); },
    mutes: () => calls.filter(c => c.method === 'PATCH' && c.body?.timeout),
    deleted: () => calls.filter(c => c.method === 'DELETE').flatMap(c => c.body?.ids ?? [c.path.split('/').at(-1)]),
    alerts: () => sent.filter(m => m.channel === settings.alertChannel),
    minutes: c => (Date.parse(c.body.timeout) - clock) / 60_000,
  };
}
const start = async (...a) => { const x = setup(...a); await x.bot.init(); return x; };

test('10 fast messages across channels: removed, muted 10 minutes, staff told', async () => {
  const x = await start();
  for (let i = 0; i < 9; i++) { await x.say(ANN, `hi ${i}`, { channel: i % 2 ? 'a' : 'b' }); x.tick(1000); }
  assert.equal(x.calls.length, 0);
  await x.say(ANN, 'hi 9', { channel: 'a' });
  assert.equal(x.mutes().length, 1);
  assert.equal(x.minutes(x.mutes()[0]), 10);
  assert.equal(x.deleted().length, 10);
  assert.equal(x.alerts().length, 1);
  assert.match(x.alerts()[0].content, /userA#1234 sent 10 messages/);
  // a message that was already on its way is removed without a second mute
  await x.say(ANN, 'late');
  assert.equal(x.deleted().length, 11);
  assert.equal(x.mutes().length, 1);
});

test('a flood arriving all at once mutes once', async () => {
  const x = await start();
  await Promise.all(Array.from({ length: 25 }, (_, i) => x.say(ANN, `x${i}`)));
  assert.equal(x.mutes().length, 1);
  assert.equal(x.deleted().length, 25);
  assert.equal(x.alerts().length, 1);
});

test('normal chatting is left alone', async () => {
  const x = await start();
  for (let i = 0; i < 40; i++) { await x.say(ANN, 'Amen'); x.tick(4000); }
  assert.equal(x.calls.length + x.sent.length, 0);
});

test('mutes get longer, and /unmute clears the count', async () => {
  const x = await start();
  const flood = async () => { for (let i = 0; i < 10; i++) await x.say(ANN, `f${i}`); };
  const got = [];
  for (let i = 0; i < 4; i++) { await flood(); got.push(x.minutes(x.mutes().at(-1))); x.tick(25 * 3600_000); }
  assert.deepEqual(got, [10, 60, 1440, 1440]);
  await x.say(MOD, `/unmute <@${ANN}>`, { roles: ['mod'] });
  assert.deepEqual(x.calls.at(-1).body, { remove: ['Timeout'] });
  await flood();
  assert.equal(x.minutes(x.mutes().at(-1)), 10);
});

test('repeats: warned first and one copy kept, then muted', async () => {
  const x = await start();
  await x.say(ANN, LONG, { channel: 'a' }); x.tick(30_000);
  await x.say(ANN, LONG.toUpperCase() + '!!!', { channel: 'b' }); x.tick(30_000);
  assert.equal(x.calls.length, 0);
  await x.say(ANN, LONG, { channel: 'c' }); x.tick(30_000);
  assert.deepEqual(x.deleted(), ['m2', 'm3']);
  assert.equal(x.mutes().length, 0);
  assert.match(x.sent[0].content, /only once/);
  await x.say(ANN, LONG, { channel: 'd' });
  assert.equal(x.mutes().length, 1);
});

test('new members: 5 fast messages mute; trusted roles are exempt', async () => {
  const x = await start();
  for (let i = 0; i < 5; i++) await x.say(ANN, `a${i}`, { joined: NEW });
  assert.equal(x.mutes().length, 1);
  assert.match(x.alerts()[0].content, /within 10 seconds/);
  for (let i = 0; i < 9; i++) await x.say(BOB, `b${i}`, { joined: NEW, roles: ['og'] });
  assert.equal(x.mutes().length, 1);
});

test('new members: tagging many people', async () => {
  const x = await start();
  const mentions = Array.from({ length: 6 }, (_, i) => `u${i}`);
  await x.say(BOB, 'hey', { mentions });
  assert.equal(x.mutes().length, 0);
  await x.say(ANN, 'hey', { mentions, joined: NEW });
  assert.equal(x.mutes().length, 1);
});

test('the same text from three new members: removed, reported once, no mutes', async () => {
  const x = await start();
  for (const u of [ANN, BOB, CAT]) await x.say(u, LONG, { joined: NEW });
  assert.deepEqual(x.deleted(), ['m1', 'm2', 'm3']);
  await x.say(id('D'), LONG, { joined: NEW });
  assert.deepEqual(x.deleted(), ['m1', 'm2', 'm3', 'm4']);
  assert.equal(x.alerts().length, 1);
  assert.equal(x.mutes().length, 0);
});

test('staff, bots, other servers and system messages are ignored', async () => {
  const x = await start();
  for (let i = 0; i < 12; i++) {
    await x.say(MOD, LONG, { roles: ['mod'] });
    await x.say(OWNER, LONG);
    await x.say(ANN, LONG, { user: { bot: {} } });
    await x.say(BOB, LONG, { server: 'OTHER' });
    await x.say(CAT, LONG, { extra: { system: { type: 'user_joined' } } });
  }
  assert.equal(x.calls.length + x.sent.length, 0);
});

test('instance admins: their messages arrive without a member', async () => {
  const noMember = { member: undefined };
  const x = await start();
  await x.say(OWNER, '/modhelp', { extra: noMember });
  assert.match(x.sent.at(-1).content, /Moderation commands/);
  await x.say(BOB, '/modhelp', { extra: noMember, user: { privileged: true } });
  assert.equal(x.sent.length, 2);
  await x.say(OWNER, '/modhelp', { extra: noMember, channel: 'a-dm' });
  assert.equal(x.sent.length, 2);
  // not staff, and no member data: looked up, and the limits still apply
  x.vof.request = (orig => (method, path, ...r) => (path.endsWith(`/members/${ANN}`) && method === 'GET'
    ? Promise.resolve({ roles: [], joined_at: OLD }) : orig(method, path, ...r)))(x.vof.request);
  for (let i = 0; i < 10; i++) await x.say(ANN, `f${i}`, { extra: noMember });
  assert.equal(x.mutes().length, 1);
});

test('watch only: alerts, but deletes and mutes nothing', async () => {
  const x = await start({ ENFORCE: 'false' });
  for (let i = 0; i < 10; i++) await x.say(ANN, `w${i}`);
  for (let i = 0; i < 3; i++) await x.say(BOB, LONG);
  assert.equal(x.calls.length, 0);
  assert.equal(x.sent.length, 2);
  assert.equal(x.alerts().length, 2);
});

test('a mute that fails is reported as failed', async () => {
  const x = await start({}, { fail: { PATCH: { status: 403 } } });
  for (let i = 0; i < 10; i++) await x.say(ANN, `w${i}`);
  assert.match(x.alerts()[0].content, /could NOT mute/);
  assert.ok(!x.sent.some(m => /is muted for/.test(m.content)));
});

test('notes: staff save (typed or by reply), anyone reads, members cannot save', async () => {
  const x = await start({}, { messages: { orig: { author: ANN, content: 'From a reply' } } });
  await x.say(ANN, '/save hack nope');
  assert.equal(x.sent.length, 0);
  await x.say(MOD, '/save Nutronics Line one\nLine two', { roles: ['mod'] });
  assert.equal(x.state.data.notes.nutronics.text, 'Line one\nLine two');
  await x.say(ANN, '#nutronics');
  assert.equal(x.sent.at(-1).content, 'Line one\nLine two');
  const before = x.sent.length;
  await x.say(ANN, '/get nutronics'); // cooldown
  assert.equal(x.sent.length, before);
  await x.say(MOD, '/save faq', { roles: ['mod'], replies: ['orig'] });
  assert.equal(x.state.data.notes.faq.text, 'From a reply');
  await x.say(BOB, '/notes');
  assert.match(x.sent.at(-1).content, /`faq`, `nutronics`/);
  await x.say(MOD, '/clear faq', { roles: ['mod'] });
  assert.ok(!('faq' in x.state.data.notes));
  // names that exist on every JS object are not notes or commands
  const n = x.sent.length;
  await x.say(ANN, '#constructor');
  await x.say(MOD, '/constructor', { roles: ['mod'] });
  assert.equal(x.sent.length, n);
});

test('commands follow role permissions; /slow and /mute by reply', async () => {
  const x = await start({}, { messages: { bad: { author: ANN, content: 'x' } } });
  await x.say(MOD, '/slow 30', { roles: ['mod'] });
  assert.match(x.sent.at(-1).content, /doesn't have the permission/);
  await x.say(OWNER, '/slow 30');
  assert.deepEqual(x.calls.at(-1), { method: 'PATCH', path: '/channels/lounge', body: { slowmode: 30 } });
  await x.say(OWNER, '/slow off');
  assert.equal(x.calls.at(-1).body.slowmode, 0);
  await x.say(MOD, '/mute 2h being rude', { roles: ['mod'], replies: ['bad'] });
  assert.equal(x.minutes(x.mutes()[0]), 120);
  assert.match(x.alerts()[0].content, /Reason: being rude/);
  await x.say(MOD, `/mute <@${BOB}>`, { roles: ['mod'] });
  assert.equal(x.minutes(x.mutes()[1]), 60);
});

test('muting staff is refused politely', async () => {
  const x = await start({}, { fail: { PATCH: { status: 403, type: 'IsElevated' } } });
  await x.say(MOD, `/mute <@${OWNER}> 1h`, { roles: ['mod'] });
  assert.match(x.sent.at(-1).content, /can't mute staff/);
});

test('welcome: grouped, capped, skips bots, replaces the last one', async () => {
  const x = await start({ WELCOME_MAX_NAMES: '3' });
  const join1 = u => x.bot.onEvent({ type: 'ServerMemberJoin', id: S, user: u, member: { _id: { server: S, user: u } } });
  for (const u of [ANN, CAT, BOB, id('D'), id('E')]) await join1(u);
  assert.equal(x.timers.length, 1);
  assert.equal(x.timers[0].ms, 30_000);
  await x.bot.sendWelcome();
  x.bot.welcomeTimer = null;
  assert.equal(x.sent[0].channel, 'Community Lounge');
  assert.ok(x.sent[0].content.startsWith(`👋 Welcome to MarkZ VOF, <@${ANN}>, <@${BOB}> and 2 more new members!`));
  assert.match(x.sent[0].content, /<#<Rules>>/);
  await join1(id('F'));
  assert.equal(x.timers[1].ms, 300_000);
  await x.bot.sendWelcome();
  assert.equal(x.calls.at(-1).path, 'Community Lounge/sent1');
  await x.say(MOD, '/welcome set Hi {names}, $& see {rules}', { roles: ['mod'] });
  assert.equal(await x.bot.welcomeText([ANN]), `Hi <@${ANN}>, $& see <#<Rules>>`);
  await x.say(MOD, '/welcome off', { roles: ['mod'] });
  x.bot.welcomeTimer = null;
  await join1(ANN);
  assert.equal(x.timers.length, 2);
});

test('state survives a restart; a damaged file stops the bot instead of wiping notes', () => {
  const file = join(mkdtempSync(join(tmpdir(), 'mod-')), 'm.json');
  const a = new ModState(file);
  a.data.notes.x = { text: 'hello' };
  a.strike(ANN, 1000, 5000);
  assert.equal(new ModState(file).data.notes.x.text, 'hello');
  assert.equal(new ModState(file).strike(ANN, 2000, 5000), 2);
  assert.equal(new ModState(file).strike(ANN, 60_000, 5000), 1);
  writeFileSync(file, '{oops');
  assert.throws(() => new ModState(file), /Can't read/);
  assert.equal(readFileSync(file, 'utf8'), '{oops');
});

test('--check passes on a good setup and names a role that is too high', async () => {
  const { vof, settings } = setup();
  const db = { async since() { return []; }, async close() {} };
  const out = [];
  assert.equal(await check(settings, vof, l => out.push(l), db), true);
  assert.match(out.join('\n'), /MODERATOR: \/mute \/unmute \/save \/clear \/welcome/);
  assert.equal(await check(settings, vof, l => out.push(l), { ...db, async since() { throw new Error('no database'); } }), false);
  assert.match(out.join('\n'), /!! {2}Member reports: no database/);
  SERVER.roles.verify = { name: 'VOF Verify', rank: 0, permissions: { a: 1 << 9, d: 0 } };
  assert.equal(await check(settings, vof, () => {}, db), true); // a non-staff role above the staff is fine
  SERVER.roles.ver.rank = 1.5;
  try {
    assert.equal(await check(settings, vof, l => out.push(l), db), false);
    assert.match(out.join('\n'), /above: Verified/);
  } finally { SERVER.roles.ver.rank = 4; delete SERVER.roles.verify; }
});

test('events: authenticates, unpacks bulk, reconnects after a close', async () => {
  const made = [];
  class FakeWS extends EventTarget {
    constructor() { super(); this.sent = []; made.push(this); }
    send(s) { this.sent.push(JSON.parse(s)); }
    close() { this.dispatchEvent(new Event('close')); }
    push(o) { this.dispatchEvent(Object.assign(new Event('message'), { data: JSON.stringify(o) })); }
  }
  const got = [];
  const ev = new Events({ wsUrl: 'x', token: 'TOK', log: quiet, WebSocketImpl: FakeWS, onEvent: e => got.push(e.type) });
  ev.backoff = 1;
  ev.start();
  made[0].dispatchEvent(new Event('open'));
  assert.deepEqual(made[0].sent[0], { type: 'Authenticate', token: 'TOK' });
  made[0].push({ type: 'Bulk', v: [{ type: 'Message' }, { type: 'ServerMemberJoin' }] });
  await new Promise(r => setTimeout(r, 5));
  assert.deepEqual(got, ['Message', 'ServerMemberJoin']);
  made[0].close();
  await new Promise(r => setTimeout(r, 20));
  assert.equal(made.length, 2);
  ev.stop();
});

test('times', () => {
  assert.deepEqual(['10m', '2h', '1d', '15', 'x', ''].map(parseMinutes), [10, 120, 1440, 15, null, null]);
  assert.deepEqual([1, 60, 90, 1440].map(minutesText), ['1 minute', '1 hour', '90 minutes', '1 day']);
});

test('a flood takes the messages just before it along, but not older ones', async () => {
  const x = await start();
  await x.say(ANN, 'good morning everyone'); // m1
  x.tick(5 * 60_000);
  await x.say(ANN, 'asdfasdfasdfasdfasdf'); // m2
  x.tick(60_000);
  for (let i = 0; i < 10; i++) await x.say(ANN, `f${i}`);
  assert.equal(x.deleted().length, 11);
  assert.ok(x.deleted().includes('m2') && !x.deleted().includes('m1'));
  assert.match(x.alerts()[0].content, /sent 10 messages/);
});

test('a second look after a flood removes what is still there', async () => {
  const ulid = (ms, end) => {
    let t = ms, s = '';
    for (let i = 0; i < 10; i++) { s = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'[t % 32] + s; t = Math.floor(t / 32); }
    return s + end.padEnd(16, '0');
  };
  const recent = [
    { _id: ulid(T0 - 30_000, 'LEFT'), author: ANN },
    { _id: ulid(T0 - 600_000, 'EARLY'), author: ANN },
    { _id: ulid(T0 + 4000, 'AFTER'), author: ANN }, // posted after an early /unmute
    { _id: ulid(T0 - 1000, 'BOB'), author: BOB },
  ];
  const x = await start({}, { recent });
  for (let i = 0; i < 10; i++) await x.say(ANN, `f${i}`);
  const before = x.deleted().length;
  assert.equal(x.timers.length, 1);
  x.timers[0].fn();
  await new Promise(r => setImmediate(r));
  assert.deepEqual(x.deleted().slice(before), [recent[0]._id]);
});

test('bad words: caught, also in disguise', () => {
  const w = new BadWords({ added: [], off: [] });
  for (const t of ['fuck', 'What the FUCK!!', 'motherfucker', 'fuuuuck', 'sh1t', '$hit', 'b!tch', 'a$$hole', 'assho1e', 'f*ck', 'sh*t', 'f**k', 'f#cking',
    'f.u.c.k', 'f u c k you', 's h i t', 's-h-i-t', '**shit**', 'fuck/you', 'you,bitch,you', 'shit123', 'ｆｕｃｋ', 'fúck', 'fu\u200bck', 'fuсk', 'bitches', 'motherf*cker', '||shit||']) {
    assert.ok(w.find(t), t);
  }
});

test('bad words: ordinary talk is left alone', () => {
  const w = new BadWords({ added: [], off: [] });
  for (const t of ['Scunthorpe', 'shiitake mushrooms', 'assassin class pass', "who're you", 'Nigeria and Niger', 'niggardly', 'snigger', 'Dick Cheney', 'cocktail', 'Fukushima',
    'damn, hell, crap', 'fire retardant', 'push it', 'pass it on', 'I a m h e r e', 'spic and span', 'Matsushita', 'title', 'a*b*c', '5 * 4', 'Amen!!! 🙏🙏', '', null,
    `<@${ANN}> hi`, 'https://example.com/shit', '1310 dinar @ $0.00076', 'f****', 'Dinar RV 2026 $$$', 'constitution', 'shirt', 'sheet', 'duck']) {
    assert.equal(w.find(t), null, String(t));
  }
});

test('swearing: removed, one reminder, staff told, no mute, staff exempt', async () => {
  const x = await start();
  await x.say(ANN, 'oh shit');
  await x.say(ANN, 'fuck this');
  assert.deepEqual(x.deleted(), ['m1', 'm2']);
  assert.equal(x.mutes().length, 0);
  assert.equal(x.sent.filter(m => m.channel === 'lounge').length, 1);
  assert.equal(x.alerts().length, 2);
  assert.match(x.alerts()[0].content, /userA#1234 used a word/);
  await x.say(MOD, 'oh shit', { roles: ['mod'] });
  assert.equal(x.deleted().length, 2);
});

test('swearing with ENFORCE=false only alerts', async () => {
  const x = await start({ ENFORCE: 'false' });
  await x.say(ANN, 'oh shit');
  assert.equal(x.calls.length, 0);
  assert.equal(x.sent.length, 1);
  assert.match(x.sent[0].content, /Watch only/);
});

test('swearing added by an edit is removed; staff and bot edits are not', async () => {
  const x = await start({}, {
    messages: { e1: { _id: 'e1', channel: 'lounge', author: ANN }, e2: { _id: 'e2', channel: 'lounge', author: MOD }, e3: { _id: 'e3', channel: 'lounge', author: CAT } },
    users: { [ANN]: { username: 'ann', discriminator: '0007' } },
  });
  const edit = (mid, content, channel = 'lounge') => x.bot.onEvent({ type: 'MessageUpdate', id: mid, channel, data: { content } });
  await edit('e1', 'hello');
  await edit('e1', 'shit', 'dm');
  await edit('e2', 'shit');
  await edit('e3', 'shit');
  await x.bot.onEvent({ type: 'MessageUpdate', id: 'e1', channel: 'lounge', data: { embeds: [] } });
  assert.equal(x.deleted().length, 0);
  await edit('e1', 'shit');
  assert.deepEqual(x.deleted(), ['e1']);
  assert.match(x.alerts()[0].content, /ann#0007/);
});

test('/badwords add, remove, on and off', async () => {
  const x = await start();
  const cmd = async t => { await x.say(MOD, t, { roles: ['mod'] }); return x.sent.at(-1).content; };
  const gone = async t => { const n = x.deleted().length; x.tick(60_000); await x.say(ANN, t); return x.deleted().length > n; };
  assert.equal(await gone('oh crap'), false);
  assert.match(await cmd('/badwords add crap, Darn*'), /Added: `crap`, `darn\*`/);
  assert.equal(await gone('oh crap'), true);
  assert.equal(await gone('darned'), true);
  assert.match(await cmd('/badwords add crap'), /already/);
  assert.match(await cmd('/badwords'), /Added by staff: `crap`, `darn\*`/);
  assert.match(await cmd('/badwords remove crap'), /Removed: `crap`/);
  assert.equal(await gone('oh crap'), false);
  assert.match(await cmd('/badwords remove tits'), /Removed/);
  assert.equal(await gone('tits'), false);
  await cmd('/badwords add tits');
  assert.equal(await gone('tits'), true);
  assert.deepEqual(x.state.data.badWords.off, []);
  assert.match(await cmd('/badwords add *'), /Use/);
  await cmd('/badwords off');
  assert.equal(await gone('shit'), false);
  await cmd('/badwords on');
  assert.equal(await gone('shit'), true);
  // members can't use it
  const n = x.sent.length;
  await x.say(BOB, '/badwords off');
  assert.equal(x.sent.length, n);
  assert.equal(x.state.data.badWords.on, true);
});

test('state saved before the filter existed still loads', () => {
  const file = join(mkdtempSync(join(tmpdir(), 'mod-')), 'moderator.json');
  writeFileSync(file, JSON.stringify({ notes: { a: { text: 'x' } }, strikes: {} }));
  assert.deepEqual(new ModState(file).data.badWords, { on: true, added: [], off: [] });
});
