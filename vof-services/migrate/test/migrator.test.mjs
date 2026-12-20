import assert from 'node:assert/strict';
import { test } from 'node:test';
import { newCode, ulidTime } from '../codes.mjs';
import { loadSettings } from '../config.mjs';
import { Migrator } from '../migrator.mjs';
import { MemoryStore } from '../store.mjs';
import { TgError } from '../telegram.mjs';

const GROUP = '-100500';
const SERVER = '01MA15BH5YSRENYH3VDMBNZ1YG';
const ADMIN_ROLE = '01MA27RV2EGRNG4N75F9NPT0BM';
const MOD_ROLE = '01MA27XQCTNR21XF4FNG9XNQVH';
const T0 = Date.UTC(2026, 11, 20, 15, 0);

const CROCK = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
function ulid(ms, tail = 'ABCDEFGHJKMNPQRS') {
  let s = '';
  for (let i = 0; i < 10; i++) { s = CROCK[ms % 32] + s; ms = Math.floor(ms / 32); }
  return s + tail;
}

function setup({ wave = 'all', env = {} } = {}) {
  let now = T0;
  const sent = [];
  const members = new Map(); // tg id -> chat member
  const tg = {
    getMe: async () => ({ id: 999, username: 'VOFMoveBot' }),
    sendMessage: async (chat, text, opts = {}) => { sent.push({ chat: String(chat), text, buttons: opts.buttons }); return { message_id: sent.length }; },
    editMessageText: async (chat, id, text) => { sent.push({ chat: String(chat), edit: id, text }); },
    pinChatMessage: async () => true,
    deleteMessage: async () => true,
    getChatMemberCount: async () => 5600,
    getChatAdministrators: async () => [...members.values()].filter(m => ['creator', 'administrator'].includes(m.status)),
    getChatMember: async (chat, id) => {
      const m = members.get(String(id));
      if (!m) throw new TgError('getChatMember', { error_code: 400, description: 'Bad Request: user not found' });
      return m;
    },
  };
  const roles = { [ADMIN_ROLE]: { name: 'ADMIN' }, [MOD_ROLE]: { name: 'MODERATOR' } };
  const vofMembers = new Map();
  const calls = [];
  const vof = {
    alerts: [],
    async request(method, path, body) {
      calls.push({ method, path, body });
      if (method === 'GET' && path === `/servers/${SERVER}`) return { name: 'MarkZ', roles };
      if (method === 'POST' && path === `/servers/${SERVER}/roles`) { roles.R_OG = { name: body.name }; return { id: 'R_OG' }; }
      if (method === 'PATCH' && path.startsWith(`/servers/${SERVER}/roles/`)) return {};
      if (method === 'POST' && /\/channels\/\w+\/invites$/.test(path)) return { _id: 'MarkZRoom' };
      let m = new RegExp(`^/servers/${SERVER}/members/(\\w+)$`).exec(path);
      if (m && method === 'GET') return { roles: vofMembers.get(m[1]) ?? [] };
      if (m && method === 'PATCH') {
        if (body.roles.includes(ADMIN_ROLE) && vof.refuseAdmin) {
          const e = new Error('VOF 403 NotElevated'); e.status = 403; throw e;
        }
        vofMembers.set(m[1], body.roles); return {};
      }
      if (method === 'GET' && path.startsWith('/users/')) return { username: 'dan', discriminator: '1234' };
      throw new Error(`unexpected ${method} ${path}`);
    },
    channelId: async name => 'C_LOUNGE',
    alert: async (ch, title, text) => { vof.alerts.push(text); return true; },
  };
  const settings = loadSettings({
    TG_BOT_TOKEN: 'x', SETUP_CODE: 'SETUP123', TG_OWNER_IDS: '1',
    ADMIN_ROLE_ID: ADMIN_ROLE, MOD_ROLE_ID: MOD_ROLE, START_WAVE: wave, ...env,
  });
  const store = new MemoryStore();
  store.state.groupId = GROUP;
  const log = { info() {}, warn() {}, error: (...a) => console.error(...a) };
  const bot = new Migrator({ settings, store, tg, vof, log, now: () => now });
  const user = (id, username, first = 'Member') => ({ id, username, first_name: first, is_bot: false });
  const join = (id, extra = {}) => members.set(String(id), { status: 'member', user: { id }, ...extra });
  const dm = (from, text) => bot.handleUpdate({ message: { chat: { id: from.id, type: 'private' }, from, text, message_id: 1 } });
  const last = id => sent.filter(s => s.chat === String(id)).at(-1);
  return { bot, store, tg, vof, sent, members, calls, vofMembers, user, join, dm, last, roles,
    advance: ms => { now += ms; }, now: () => now };
}

test('codes look right and ULID times decode', () => {
  assert.match(newCode(), /^VOF-[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{4}$/);
  assert.equal(ulidTime(ulid(T0)), T0);
  assert.equal(ulidTime('01MA10H9C3BDWXGDZSYYC32XZV') > Date.UTC(2026, 0, 1), true);
});

test('only group members get a code; banned members are refused', async () => {
  const s = setup();
  await s.bot.init();
  const stranger = s.user(10, 'stranger');
  await s.dm(stranger, '/start join');
  assert.match(s.last(10).text, /only give invites to members/);
  s.join(11, { status: 'kicked' });
  await s.dm(s.user(11, 'troll'), '/start');
  assert.match(s.last(11).text, /can't get a VOF invite/);
  assert.equal(s.store.inviteMap.size, 0);
});

test('a member moves over: code, sign-up, server join, OG badge', async () => {
  const s = setup();
  await s.bot.init();
  const dan = s.user(20, 'DinarDan', 'Dan');
  s.join(20);
  await s.dm(dan, '/start join');
  const rec = await s.store.get(20);
  assert.equal(rec.state, 'issued');
  assert.ok(s.store.inviteMap.has(rec.code), 'invite is in Stoat');
  assert.match(s.last(20).text, new RegExp(rec.code));
  assert.equal(s.last(20).buttons[0][0].url, `https://chat.joinvof.com/login/create/${rec.code}`);

  // Asking again gives the same code, not a second one.
  await s.dm(dan, '/join');
  assert.equal(s.store.inviteMap.size, 1);
  assert.equal((await s.store.get(20)).code, rec.code);

  // Signs up with it.
  s.advance(60_000);
  const account = ulid(s.now());
  s.store.signUp(rec.code, account);
  await s.bot.tick();
  assert.equal((await s.store.get(20)).state, 'claimed');
  assert.equal(s.last(20).buttons[0][0].url, 'https://chat.joinvof.com/invite/MarkZRoom');

  // Name is now theirs.
  const names = await s.bot.reservedNames();
  assert.deepEqual(names.find(n => n.name === 'DinarDan'), { name: 'DinarDan', owner: account });

  // Joins the server -> OG role.
  s.store.joinServer(SERVER, account);
  await s.bot.tick();
  const done = await s.store.get(20);
  assert.equal(done.state, 'done');
  assert.deepEqual(s.vofMembers.get(account), ['R_OG']);
  assert.equal(s.roles.R_OG.name, 'Telegram OG');
  assert.match(s.last(20).text, /Welcome to VOF/);

  await s.dm(dan, '/start');
  assert.match(s.last(20).text, /already moved over as <b>dan#1234<\/b>/);
});

test('waves: closed and staff waves put members on the list, then serve them', async () => {
  const s = setup({ wave: 'closed' });
  await s.bot.init();
  s.join(30);
  s.join(31, { status: 'administrator', can_promote_members: false });
  await s.dm(s.user(30, 'amy'), '/start');
  assert.match(s.last(30).text, /opening in waves/);
  assert.equal((await s.store.get(30)).waitlisted, true);

  // Owner can always get one (for testing).
  s.join(1);
  await s.dm(s.user(1, 'jeremy'), '/start');
  assert.equal((await s.store.get(1)).state, 'issued');

  await s.dm(s.user(1, 'jeremy'), '/wave staff');
  await s.dm(s.user(31, 'treebeard', 'Treebeard'), '/start');
  assert.equal((await s.store.get(31)).state, 'issued');
  assert.equal((await s.store.get(31)).staffRole, 'mod');
  await s.bot.tick();
  assert.equal((await s.store.get(30)).waitlisted, true, 'still waiting in the staff wave');

  await s.dm(s.user(1, 'jeremy'), '/allow @amy');
  await s.dm(s.user(1, 'jeremy'), '/wave early');
  await s.bot.tick();
  const amy = await s.store.get(30);
  assert.equal(amy.state, 'issued');
  assert.match(s.last(30).text, /Your turn/);
});

test('non-admins cannot run admin commands', async () => {
  const s = setup({ wave: 'closed' });
  await s.bot.init();
  s.join(40);
  await s.dm(s.user(40, 'sneaky'), '/wave all');
  assert.equal(s.bot.wave, 'closed');
  assert.doesNotMatch(s.last(40).text, /Admin commands/);
});

test('Telegram admins get their staff role; a refused role falls back to an alert', async () => {
  const s = setup({ env: { ALERT_CHANNEL: 'Admin Hub' } });
  await s.bot.init();
  s.join(50, { status: 'administrator', can_promote_members: true });
  s.join(51, { status: 'administrator' });
  await s.dm(s.user(50, 'boss'), '/start');
  await s.dm(s.user(51, 'helper'), '/start');
  const a = ulid(s.now() + 1000, 'AAAAAAAAAAAAAAAA');
  const b = ulid(s.now() + 2000, 'BBBBBBBBBBBBBBBB');
  s.store.signUp((await s.store.get(50)).code, a);
  s.store.signUp((await s.store.get(51)).code, b);
  s.store.joinServer(SERVER, a);
  s.store.joinServer(SERVER, b);
  s.vof.refuseAdmin = true;
  await s.bot.tick(); // links
  await s.bot.tick(); // joins
  assert.deepEqual(s.vofMembers.get(b).sort(), [MOD_ROLE, 'R_OG'].sort());
  assert.deepEqual(s.vofMembers.get(a), ['R_OG']);
  assert.ok(s.vof.alerts.some(t => /Please give them the Admin role/.test(t)));
  assert.ok(s.vof.alerts.some(t => /given the Moderator role/.test(t)));
  assert.equal((await s.store.get(50)).staffRoleGiven, false);
});

test('a code used with an existing VOF account is not linked', async () => {
  const s = setup();
  await s.bot.init();
  s.join(60);
  await s.dm(s.user(60, 'mallory'), '/start');
  const old = ulid(T0 - 5 * 86400_000);
  s.store.signUp((await s.store.get(60)).code, old);
  await s.bot.tick();
  const rec = await s.store.get(60);
  assert.equal(rec.state, 'mismatch');
  assert.equal(rec.vofUserId, null);
  assert.match(s.last(60).text, /already had a VOF account/);
  assert.ok(s.sent.some(m => m.chat === '1' && /\/link 60/.test(m.text)), 'owner told how to link');

  // An admin links it after checking.
  await s.dm(s.user(1, 'jeremy'), `/link 60 ${old}`);
  assert.equal((await s.store.get(60)).state, 'claimed');
});

test('unused codes run out and are removed from Stoat', async () => {
  const s = setup();
  await s.bot.init();
  s.join(70);
  await s.dm(s.user(70, 'slow'), '/start');
  const { code } = await s.store.get(70);
  s.advance(8 * 86400_000);
  await s.bot.tick();
  assert.equal((await s.store.get(70)).state, 'expired');
  assert.equal(s.store.inviteMap.has(code), false);
  await s.dm(s.user(70, 'slow'), '/start');
  const again = await s.store.get(70);
  assert.equal(again.state, 'issued');
  assert.notEqual(again.code, code);
  assert.match(s.last(70).text, /ran out/);
});

test('hourly limit puts people on the list; staff skip it', async () => {
  const s = setup({ env: { MAX_CODES_PER_HOUR: '2' } });
  await s.bot.init();
  for (const id of [80, 81, 82]) { s.join(id); await s.dm(s.user(id, `m${id}`), '/start'); }
  assert.equal((await s.store.get(82)).waitlisted, true);
  assert.match(s.last(82).text, /Lots of people/);
  s.join(83, { status: 'administrator' });
  await s.dm(s.user(83, 'mod'), '/start');
  assert.equal((await s.store.get(83)).state, 'issued');
  s.advance(61 * 60_000);
  await s.bot.tick();
  assert.equal((await s.store.get(82)).state, 'issued');
});

test('setup in the group, join post and live counter', async () => {
  const s = setup();
  delete s.store.state.groupId;
  await s.bot.init();
  const admin = s.user(90, 'groupadmin');
  s.members.set('90', { status: 'creator', user: admin });
  const groupMsg = text => s.bot.handleUpdate({ message: { chat: { id: Number(GROUP), type: 'supergroup' }, from: admin, text, message_id: 5 } });
  await groupMsg('/vofsetup WRONG');
  assert.equal(s.bot.groupId, '');
  await groupMsg('/vofsetup@VOFMoveBot SETUP123');
  assert.equal(s.bot.groupId, GROUP);
  assert.ok(s.bot.isOwner(90));

  await s.dm(admin, '/post');
  const post = s.sent.find(m => m.chat === GROUP && /moving to its own home/.test(m.text));
  assert.ok(post);
  assert.match(post.text, /<b>0<\/b> of 5,600 members moved over/);
  assert.equal(post.buttons[0][0].url, 'https://t.me/VOFMoveBot?start=join');

  // Someone moves over; the counter is edited after COUNTER_MINUTES.
  s.join(91);
  await s.dm(s.user(91, 'x'), '/start');
  const acc = ulid(s.now() + 1);
  s.store.signUp((await s.store.get(91)).code, acc);
  s.store.joinServer(SERVER, acc);
  await s.bot.tick(); await s.bot.tick();
  s.advance(11 * 60_000);
  await s.bot.tick();
  const edit = s.sent.filter(m => m.edit).at(-1);
  assert.match(edit.text, /<b>1<\/b> of 5,600/);

  // Staff names are reserved even before they move.
  const names = await s.bot.reservedNames();
  assert.ok(names.some(n => n.name === 'groupadmin' && n.owner === ''));
});

test('an anonymous admin can run /vofsetup', async () => {
  const s = setup();
  delete s.store.state.groupId;
  await s.bot.init();
  await s.bot.handleUpdate({ message: {
    chat: { id: Number(GROUP), type: 'supergroup' }, message_id: 7, text: '/vofsetup SETUP123',
    from: { id: 1087968824, is_bot: true, first_name: 'Group', username: 'GroupAnonymousBot' },
    sender_chat: { id: Number(GROUP), title: 'MarkZ VOF', type: 'supergroup' },
  } });
  assert.equal(s.bot.groupId, GROUP);
  assert.equal(s.bot.isOwner(1087968824), false);
});

test('topics: replies go to the topic, a closed topic falls back to a private message, /vofpost posts in its topic', async () => {
  const s = setup();
  delete s.store.state.groupId;
  await s.bot.init();
  const admin = s.user(95, 'boss');
  s.members.set('95', { status: 'creator', user: admin });
  const realSend = s.tg.sendMessage;
  s.tg.sendMessage = async (chat, text, opts = {}) => {
    if (String(chat) === GROUP && opts.message_thread_id === 7) throw new TgError('sendMessage', { error_code: 400, description: 'Bad Request: TOPIC_CLOSED' });
    const r = await realSend(chat, text, opts);
    s.sent.at(-1).thread = opts.message_thread_id;
    return r;
  };
  const inTopic = (text, topic) => s.bot.handleUpdate({ message: { chat: { id: Number(GROUP), type: 'supergroup', is_forum: true },
    from: admin, text, message_id: 9, is_topic_message: true, message_thread_id: topic } });
  await inTopic('/vofsetup SETUP123', 7);
  assert.equal(s.bot.groupId, GROUP);
  assert.match(s.last(95).text, /set up for this group/);
  await inTopic('/vofpost', 12);
  const post = s.sent.find(m => m.chat === GROUP && /moving to its own home/.test(m.text));
  assert.equal(post.thread, 12);
  assert.equal(s.bot.state.joinThreadId, 12);
});
