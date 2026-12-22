#!/usr/bin/env node
// VOF moderation bot.
//
//   node moderator/main.mjs           run the bot (what Docker does)
//   node moderator/main.mjs --check   check the bot's account, role and channels, then exit

import { realpathSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { VofClient } from '../poster/vof.mjs';
import { loadSettings } from './config.mjs';
import { Events } from './events.mjs';
import { Moderator } from './moderator.mjs';
import { can, isStaff, permissionsOf } from './perms.mjs';
import { ReportSource, Reports } from './reports.mjs';
import { ModState } from './state.mjs';

const stamp = (fn, tag) => (...a) => fn(new Date().toISOString(), ...(tag ? [tag] : []), ...a);
const log = { info: stamp(console.log), warn: stamp(console.warn, 'WARN'), error: stamp(console.error, 'ERROR') };

export async function check(settings, vof, print = console.log, source = new ReportSource(settings.mongoUrl)) {
  let ok = true;
  const line = (good, text) => { print(`${good ? '  OK ' : '  !! '} ${text}`); if (!good) ok = false; };
  try {
    const me = await vof.me();
    line(true, `Bot account ${me.username}#${me.discriminator}`);
    const server = await vof.request('GET', `/servers/${settings.serverId}`);
    line(true, `Server "${server.name}"`);
    const member = await vof.request('GET', `/servers/${settings.serverId}/members/${me._id}`);
    const roles = server.roles ?? {};
    const perms = permissionsOf(server, me._id, member.roles);
    const need = ['ViewChannel', 'ReadMessageHistory', 'SendMessage', 'ManageMessages', 'TimeoutMembers', 'ManageChannel', 'BypassSlowmode'];
    const missing = need.filter(p => !can(perms, p));
    line(!missing.length, missing.length ? `The bot's role is missing: ${missing.join(', ')}` : 'The bot has every permission it needs');

    const staff = Object.entries(roles).filter(([id]) => !member.roles?.includes(id))
      .map(([id, r]) => [r, permissionsOf(server, '', [id])]).filter(([, p]) => isStaff(p));

    // It can only mute people whose highest role is below its own. Roles ranked among
    // or above the staff roles (such as VOF Verify's) are left out: they aren't members'.
    const rank = r => r.rank ?? 0;
    const top = Math.min(...(member.roles ?? []).map(id => roles[id]?.rank ?? Infinity));
    const lowestStaff = Math.max(-1, ...staff.map(([r]) => rank(r)));
    const above = Object.entries(roles).filter(([id, r]) => !member.roles?.includes(id)
      && rank(r) > lowestStaff && rank(r) < top).map(([, r]) => r.name);
    line(!above.length, above.length ? `Drag the bot's role above: ${above.join(', ')} (it can't mute them now)` : "The bot's role is above every member role");

    print('  --  Staff roles (limits do not apply to them) and what they can use:');
    for (const [r, p] of staff) {
      const cmds = [can(p, 'TimeoutMembers') && '/mute /unmute', can(p, 'ManageMessages') && '/save /clear /welcome', can(p, 'ManageChannel') && '/slow'].filter(Boolean);
      print(`        ${r.name}: ${cmds.join(' ') || 'notes only'}`);
    }
    for (const [what, name] of [['Staff alerts', settings.alertChannel], ['Welcome messages', settings.welcomeChannel], ['Rules link', settings.rulesChannel]]) {
      try { line(true, `${what}: "${name}" ${await vof.channelId(name)}`); } catch (e) { line(false, `${what}: ${e.message.split('\n')[0]}`); }
    }
    if (settings.reports) {
      try { await source.since('Z'); line(true, 'Member reports: can read them from the database'); } catch (e) { line(false, `Member reports: ${e.message}`); }
    }
  } catch (e) { line(false, e.message); } finally { await source.close(); }
  print(`\n  Mode: ${settings.enforce ? 'on (deletes and mutes)' : 'watch only (alerts, no deleting or muting)'}`);
  print(`  Flood: ${settings.floodCount} messages in ${settings.floodSeconds}s. New members (first ${settings.newHours}h): ${settings.newFloodCount} in ${settings.newFloodSeconds}s.`);
  print(`  Repeats: ${settings.repeatCount} in ${settings.repeatMinutes} min. Mutes: ${settings.muteMinutes.join(', ')} min.`);
  return ok;
}

async function main(argv) {
  const settings = loadSettings();
  if (!settings.serverId) throw new Error('VOF_SERVER_ID is not set.');
  if (!settings.muteMinutes.length) throw new Error('MUTE_MINUTES needs at least one number.');
  const client = name => new VofClient({ name, serverId: settings.serverId, log });
  const vof = client('VOF moderation');
  if (argv.includes('--check')) { process.exitCode = (await check(settings, vof)) ? 0 : 1; return; }

  const state = new ModState(join(settings.dataDir, 'moderator.json'));
  const bot = await new Moderator({ settings, vof, act: client('VOF moderation actions'), state, log }).init();
  const { ws } = await vof.request('GET', '/');
  const events = new Events({ wsUrl: process.env.VOF_WS_URL || ws, token: vof.token, log, onEvent: e => bot.onEvent(e) });
  events.start();
  setInterval(() => bot.refresh().catch(e => log.warn(`Could not refresh roles: ${e.message}`)), 10 * 60_000);
  if (settings.reports) {
    const reports = new Reports({ settings, vof, state, source: new ReportSource(settings.mongoUrl), log });
    const poll = () => reports.poll().catch(e => log.warn(`Could not read member reports: ${e.message}`));
    poll();
    setInterval(poll, settings.reportsSeconds * 1000);
  }
  log.info(`Moderation bot running in "${bot.server.name}", ${settings.enforce ? 'enforcing' : 'watch only'}.`);
}

const isMain = (() => { try { return realpathSync(process.argv[1]) === fileURLToPath(import.meta.url); } catch { return false; } })();
if (isMain) main(process.argv.slice(2)).catch(e => { console.error(e.message); process.exit(1); });
