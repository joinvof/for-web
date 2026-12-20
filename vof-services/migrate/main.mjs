#!/usr/bin/env node
// VOF Telegram move bot: gives each member of the MarkZ Telegram group a
// one-use invite to chat.joinvof.com and carries them over.
//
//   node migrate/main.mjs           run the bot (what Docker does)
//   node migrate/main.mjs --check   check Telegram, the database and VOF, then exit

import http from 'node:http';
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { VofClient } from '../poster/vof.mjs';
import { loadSettings } from './config.mjs';
import { Migrator } from './migrator.mjs';
import { MongoStore } from './store.mjs';
import { Telegram } from './telegram.mjs';

const log = {
  info: (...a) => console.log(new Date().toISOString(), ...a),
  warn: (...a) => console.warn(new Date().toISOString(), 'WARN', ...a),
  error: (...a) => console.error(new Date().toISOString(), 'ERROR', ...a),
};

/** Small HTTP server inside the Docker network, for VOF Guard. Not published. */
export function startHttp(bot, port) {
  const server = http.createServer(async (req, res) => {
    const send = (status, obj) => {
      const body = JSON.stringify(obj);
      res.writeHead(status, { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) });
      res.end(body);
    };
    try {
      const path = (req.url ?? '/').split('?')[0];
      if (req.method !== 'GET') return send(405, { error: 'GET only' });
      if (path === '/health') return send(200, { ok: true });
      if (path === '/reserved-names') return send(200, { updated: new Date().toISOString(), names: await bot.reservedNames() });
      if (path === '/stats') {
        const n = await bot.numbers();
        return send(200, { wave: n.wave, moved: n.moved, total: n.total, ...n.counts });
      }
      return send(404, { error: 'not found' });
    } catch (e) {
      log.error(`HTTP ${req.url}: ${e.message}`);
      return send(500, { error: 'failed' });
    }
  });
  server.listen(port, () => log.info(`Name list for VOF Guard on :${port}/reserved-names`));
  return server;
}

async function check(settings) {
  let ok = true;
  const line = (good, text) => { console.log(`${good ? '  OK ' : '  !! '} ${text}`); if (!good) ok = false; };

  const tg = new Telegram({ token: settings.tgToken, log });
  let botUsername = '';
  try {
    const me = await tg.getMe();
    botUsername = me.username;
    line(true, `Telegram bot @${me.username}${me.can_read_all_group_messages ? '' : ' (privacy mode on: fine, it only needs commands)'}`);
  } catch (e) { line(false, `Telegram bot token: ${e.message}`); }

  const store = new MongoStore({ url: settings.mongoUrl, stoatDb: settings.stoatDb, ownDb: settings.ownDb });
  let state = {};
  try {
    await store.connect();
    const n = await store.ping();
    state = await store.getState();
    line(true, `Database: ${n} invite code(s) in Stoat so far`);
  } catch (e) { line(false, `Database (${settings.mongoUrl}): ${e.message}`); }

  const groupId = settings.groupId || state.groupId;
  if (!groupId) {
    line(true, `Telegram group: not set up yet. After starting, add @${botUsername || 'the bot'} to the group as an admin and send there:  /vofsetup ${settings.setupCode || '<SETUP_CODE>'}`);
  } else {
    try {
      const chat = await tg.getChat(groupId);
      const me = await tg.getMe();
      const m = await tg.getChatMember(groupId, me.id);
      line(m.status === 'administrator', `Telegram group "${chat.title}" (${groupId}): bot is ${m.status}${m.status === 'administrator' ? '' : '; make it an admin so it can pin the Join post'}`);
    } catch (e) { line(false, `Telegram group ${groupId}: ${e.message}`); }
  }

  const vof = new VofClient({ name: 'vof-migrate', serverId: settings.serverId, log });
  try {
    const me = await vof.me();
    line(true, `VOF bot ${me.username}#${me.discriminator}`);
    const server = await vof.request('GET', `/servers/${settings.serverId}`);
    line(true, `VOF server "${server.name}"`);
    const roles = server.roles ?? {};
    const name = id => roles[id]?.name;

    // The bot's own role needs these, and must rank above the roles it hands out.
    const mine = (await vof.request('GET', `/servers/${settings.serverId}/members/${me._id}`).catch(() => null))?.roles ?? [];
    let allow = BigInt(server.default_permissions ?? 0);
    for (const id of mine) allow |= BigInt(roles[id]?.permissions?.a ?? 0);
    const PERMS = { 'Manage Roles': 1n << 3n, 'Assign Roles': 1n << 9n, 'Invite Others': 1n << 25n };
    const missing = Object.entries(PERMS).filter(([, bit]) => !(allow & bit)).map(([n]) => n);
    line(!missing.length, missing.length ? `VOF bot's role is missing: ${missing.join(', ')}` : 'VOF bot has Manage Roles, Assign Roles and Invite Others');
    const top = Math.min(...mine.map(id => roles[id]?.rank ?? Infinity));
    const above = id => !roles[id] || top < (roles[id].rank ?? Infinity);
    line(above(settings.modRoleId), above(settings.modRoleId) ? 'VOF bot\'s role is above Moderator' : 'Drag the VOF bot\'s role above Moderator in Server Settings > Roles');
    if (!above(settings.adminRoleId)) console.log('  --  Bot role is below Admin: Telegram admins get an alert to staff instead of the Admin role (fine).');
    line(!!name(settings.adminRoleId), `Admin role: ${name(settings.adminRoleId) ?? `not found (${settings.adminRoleId || 'ADMIN_ROLE_ID empty'})`}`);
    line(!!name(settings.modRoleId), `Moderator role: ${name(settings.modRoleId) ?? `not found (${settings.modRoleId || 'MOD_ROLE_ID empty'})`}`);
    const og = settings.ogRoleId || state.ogRoleId || Object.entries(roles).find(([, r]) => r.name?.toLowerCase() === settings.ogRoleName.toLowerCase())?.[0];
    line(true, `OG badge role: ${og ? `"${name(og)}" ${og}` : `none yet; the bot makes "${settings.ogRoleName}" when the first member arrives (needs Manage Roles)`}`);
    const invite = settings.serverInvite || state.serverInvite;
    if (invite) line(true, `Server invite: ${settings.webUrl}/invite/${invite}`);
    else {
      try { line(true, `Server invite: made in "${settings.inviteChannel}" when the first account is made (channel ${await vof.channelId(settings.inviteChannel)})`); }
      catch (e) { line(false, `Invite channel "${settings.inviteChannel}": ${e.message}`); }
    }
    if (settings.alertChannel) {
      try { await vof.channelId(settings.alertChannel); line(true, `Staff alerts go to "${settings.alertChannel}"`); }
      catch (e) { console.log(`  --  No VOF channel "${settings.alertChannel}"; alerts go to the bot owners on Telegram. (${e.message.split('\n')[0]})`); }
    } else line(true, 'Staff alerts go to the bot owners on Telegram (ALERT_CHANNEL is empty)');
  } catch (e) { line(false, `VOF: ${e.message}`); }

  console.log(`\n  Wave: ${state.wave ?? settings.startWave}. Staff roles: ${settings.staffRoles}. Codes per hour: ${settings.maxCodesPerHour}. Codes last ${settings.codeTtlDays} days.`);
  await store.close();
  return ok;
}

async function run(settings) {
  const store = await new MongoStore({ url: settings.mongoUrl, stoatDb: settings.stoatDb, ownDb: settings.ownDb }).connect();
  const tg = new Telegram({ token: settings.tgToken, log });
  const vof = new VofClient({ name: 'VOF move', serverId: settings.serverId, log });
  const bot = await new Migrator({ settings, store, tg, vof, log }).init();
  log.info(`VOF move bot @${bot.botUsername} running. Group ${bot.groupId || '(not set up: send /vofsetup <code> in the group)'}, wave ${bot.wave}.`);
  startHttp(bot, settings.httpPort);

  setInterval(() => bot.tick(), settings.checkSeconds * 1000);
  bot.tick();

  let offset = (await store.getState()).updateOffset ?? 0;
  for (;;) {
    try {
      const updates = await tg.getUpdates(offset, 50);
      for (const u of updates) {
        offset = u.update_id + 1;
        // Handled one after another; each member's request is quick.
        await bot.handleUpdate(u).catch(e => log.error(`Update ${u.update_id}: ${e.stack ?? e.message}`));
      }
      if (updates.length) await store.setState({ updateOffset: offset });
    } catch (e) {
      log.warn(`Telegram: ${e.message}`);
      if (/terminated by other getUpdates|Conflict/i.test(e.message)) log.warn('Another copy of this bot is running with the same token.');
      await new Promise(r => setTimeout(r, 5000));
    }
  }
}

const isMain = (() => {
  try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; }
})();

if (isMain) {
  const settings = loadSettings();
  if (process.argv.includes('--check')) {
    process.exit((await check(settings)) ? 0 : 1);
  }
  await run(settings);
}
