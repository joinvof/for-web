// The Telegram -> VOF migration bot: hands out one-use invite codes to members of
// the MarkZ Telegram group, links each new VOF account to its Telegram member,
// and gives them the Telegram OG badge (and staff their roles) once they join.

import { newCode, ULID_RE, ulidTime } from './codes.mjs';
import { BUTTONS, T } from './texts.mjs';
import { esc, fullName, inGroup, isTgStaff, TgError } from './telegram.mjs';
import { WAVES } from './config.mjs';

const HOUR = 3600_000;
const DAY = 24 * HOUR;
// A sign-up whose account is older than its code reused an existing account
// (Stoat returns the old account when the email is already registered).
const CLOCK_SLACK = 10 * 60_000;
const MAX_ROLE_TRIES = 5;

export class Migrator {
  constructor({ settings, store, tg, vof, log = console, now = () => Date.now() }) {
    Object.assign(this, { settings, store, tg, vof, log, now });
    this.busy = new Set(); // Telegram ids with a request running
    this.adminCache = new Map(); // Telegram id -> {staff, until}
    this.state = {};
  }

  async init() {
    this.state = await this.store.getState();
    if (!this.state.wave) await this.saveState({ wave: this.settings.startWave });
    const me = await this.tg.getMe();
    this.botUsername = me.username;
    this.botId = String(me.id);
    return this;
  }

  get groupId() { return this.settings.groupId || this.state.groupId || ''; }
  get wave() { return this.state.wave ?? 'closed'; }

  async saveState(patch) {
    Object.assign(this.state, patch);
    await this.store.setState(patch);
  }

  isOwner(tgId) {
    const id = String(tgId);
    return this.settings.ownerIds.includes(id) || (this.state.ownerIds ?? []).includes(id);
  }

  /** Owners and admins of the Telegram group can run admin commands. */
  async isAdmin(tgId) {
    if (this.isOwner(tgId)) return true;
    if (!this.groupId) return false;
    const hit = this.adminCache.get(String(tgId));
    if (hit && hit.until > this.now()) return hit.staff;
    let staff = false;
    try { staff = isTgStaff(await this.tg.getChatMember(this.groupId, tgId)); } catch { /* not in group */ }
    this.adminCache.set(String(tgId), { staff, until: this.now() + 5 * 60_000 });
    return staff;
  }

  /** "admin", "mod" or null for a Telegram group member. */
  staffRoleFor(tgId, member) {
    const id = String(tgId);
    if (this.settings.staffAdminIds.includes(id)) return 'admin';
    if (this.settings.staffModIds.includes(id)) return 'mod';
    if (!isTgStaff(member) || member.user?.is_bot) return null;
    if (member.status === 'creator' || member.can_promote_members) return 'admin';
    return 'mod';
  }

  async waveAllows(tgId, username, staffRole) {
    if (this.isOwner(tgId)) return true;
    switch (this.wave) {
      case 'all': return true;
      case 'early': return !!staffRole || await this.store.isAllowed(tgId, username);
      case 'staff': return !!staffRole;
      default: return false;
    }
  }

  // ------------------------------------------------------------ Telegram

  async handleUpdate(u) {
    const msg = u.message;
    if (!msg?.chat) return;
    // A group that becomes a supergroup gets a new id.
    if (msg.migrate_to_chat_id && String(msg.chat.id) === this.groupId) {
      await this.saveState({ groupId: String(msg.migrate_to_chat_id) });
      this.log.info(`Group moved to ${msg.migrate_to_chat_id}`);
      return;
    }
    if (!msg.text || !msg.from) return;
    const [first, ...args] = msg.text.trim().split(/\s+/);
    if (!first.startsWith('/')) return;
    const [cmdName, target] = first.toLowerCase().split('@');
    if (target && this.botUsername && target !== this.botUsername.toLowerCase()) return;
    if (msg.chat.type === 'private') return this.onPrivate(msg, cmdName, args);
    return this.onGroup(msg, cmdName, args);
  }

  /** Reply in the group, in the message's topic. If the topic is closed (or
   *  the bot can't post), tell the sender in a private chat instead. */
  async groupReply(msg, text) {
    const chatId = String(msg.chat.id);
    const thread = msg.is_topic_message ? { message_thread_id: msg.message_thread_id } : {};
    try {
      await this.tg.sendMessage(chatId, text, thread);
    } catch (e) {
      this.log.warn(`Group reply failed (${e.message}); trying a private message`);
      if (msg.sender_chat || msg.from?.is_bot) return;
      await this.tg.sendMessage(msg.from.id, text).catch(e2 => this.log.warn(`Private reply failed too: ${e2.message}. They need to /start the bot first.`));
    }
  }

  async onGroup(msg, cmd, args) {
    const chatId = String(msg.chat.id);
    const anonymousAdmin = String(msg.sender_chat?.id ?? '') === chatId;
    if (cmd === '/vofsetup') {
      if (!this.settings.setupCode || args[0] !== this.settings.setupCode) return;
      await this.tg.deleteMessage(chatId, msg.message_id).catch(() => {});
      // An admin posting anonymously (as the group) shows up as the group itself.
      let member = null;
      if (!anonymousAdmin) {
        try { member = await this.tg.getChatMember(chatId, msg.from.id); } catch (e) { this.log.warn(`/vofsetup: ${e.message}`); }
      }
      if (!anonymousAdmin && !isTgStaff(member)) {
        this.log.warn(`/vofsetup refused for ${msg.from.id} (${member?.status ?? 'not found'}${msg.sender_chat ? `, sent as ${msg.sender_chat.title}` : ''})`);
        await this.groupReply(msg, 'Only an admin of this group can set the bot up here. If you post as a channel, switch to posting as yourself and try again.');
        return;
      }
      if (this.settings.groupId && this.settings.groupId !== chatId) {
        await this.groupReply(msg, 'This bot is set to a different group (TG_GROUP_ID).');
        return;
      }
      const owners = new Set(this.state.ownerIds ?? []);
      if (!anonymousAdmin) owners.add(String(msg.from.id));
      await this.saveState({ groupId: chatId, ownerIds: [...owners] });
      await this.refreshStaff().catch(e => this.log.warn(`Staff list: ${e.message}`));
      await this.groupReply(msg, '✅ The VOF move bot is set up for this group. Open a private chat with me and send /help for the admin commands.');
      this.log.info(`Set up for group ${chatId} by ${msg.from.id}`);
      return;
    }
    if (cmd === '/vofpost' && chatId === this.groupId && (anonymousAdmin || await this.isAdmin(msg.from.id))) {
      await this.tg.deleteMessage(chatId, msg.message_id).catch(() => {});
      // In a group with topics, the post goes in the topic /vofpost was sent in.
      const threadId = msg.is_topic_message ? msg.message_thread_id : null;
      try {
        await this.postJoin({ threadId });
      } catch (e) {
        this.log.warn(`/vofpost failed: ${e.message}`);
        await this.groupReply(msg, `Couldn't post here: ${e.description || e.message}. Try an open topic, or give the bot "Manage topics".`);
      }
    }
  }

  async onPrivate(msg, cmd, args) {
    const from = msg.from;
    const reply = (text, opts) => this.tg.sendMessage(msg.chat.id, text, opts);
    if (cmd === '/start' || cmd === '/join') return this.requestCode(from);
    const admin = await this.isAdmin(from.id);
    if (cmd === '/help' || !admin) return reply(admin ? `${T.help}\n\n${T.adminHelp}` : T.help);
    try {
      switch (cmd) {
        case '/status': return reply(await this.statusText());
        case '/wave': return reply(await this.setWave(args[0]));
        case '/allow':
          if (!args.length) return reply('Send /allow followed by @usernames or Telegram ids.');
          await this.store.allow(args);
          return reply(`✅ Added ${args.length} to the early list (${await this.store.allowCount()} in total).${this.wave === 'early' ? '' : ' They can get a code once the wave is "early" or "all".'}`);
        case '/disallow':
          await this.store.disallow(args);
          return reply(`Removed ${args.length} from the early list.`);
        case '/post': {
          let id;
          try { id = await this.postJoin(); } catch (e) {
            return reply(`Couldn't post in the group: ${esc(e.description || e.message)}. If the group has topics, send /vofpost in the topic where the post should go (an open one, or give the bot "Manage topics").`);
          }
          return reply(id ? '✅ Posted and pinned in the group. The counter updates on its own.' : 'The group isn\'t set up yet: send /vofsetup with the setup code in the group first.');
        }
        case '/find': return reply(await this.findText(args[0]));
        case '/reset': return reply(await this.reset(args[0]));
        case '/link': return reply(await this.manualLink(args[0], args[1], from));
        default: return reply(`${T.help}\n\n${T.adminHelp}`);
      }
    } catch (e) {
      this.log.error(`Admin command ${cmd} failed: ${e.stack ?? e.message}`);
      return reply(`That didn't work: ${esc(e.message)}`);
    }
  }

  // ------------------------------------------------------------ codes

  /**
   * A member asks for their invite.
   * @param {object} user Telegram user
   * @param {object} [o]
   * @param {boolean} [o.fromWaitlist] the bot is coming back to someone on the list
   */
  async requestCode(user, { fromWaitlist = false } = {}) {
    const id = String(user.id);
    if (this.busy.has(id)) {
      if (!fromWaitlist) await this.tg.sendMessage(id, T.slowDown);
      return 'busy';
    }
    this.busy.add(id);
    try {
      return await this.#requestCode(user, id, fromWaitlist);
    } catch (e) {
      this.log.error(`Code for ${id} failed: ${e.stack ?? e.message}`);
      if (!fromWaitlist) await this.tg.sendMessage(id, T.trouble).catch(() => {});
      return 'error';
    } finally {
      this.busy.delete(id);
    }
  }

  async #requestCode(user, id, fromWaitlist) {
    const say = (text, opts) => this.tg.sendMessage(id, text, opts);
    if (!this.groupId) { if (!fromWaitlist) await say(T.noGroup); return 'no-group'; }
    if (user.is_bot) { await say(T.isBot); return 'bot'; }

    let rec = await this.store.get(id);
    if (rec?.state === 'done') {
      if (!fromWaitlist) await say(T.alreadyDone({ vofName: await this.vofName(rec.vofUserId) }), { buttons: BUTTONS.open(this.settings.webUrl) });
      return 'done';
    }
    if (rec?.state === 'claimed') {
      if (!fromWaitlist) await this.sendClaimed(id);
      return 'claimed';
    }

    let member = null;
    try {
      member = await this.tg.getChatMember(this.groupId, id);
    } catch (e) {
      if (!(e instanceof TgError) || e.code !== 400) throw e; // 400 = not in the group
    }
    if (member?.status === 'kicked') { await say(T.banned); await this.store.put(id, { waitlisted: false }); return 'banned'; }
    if (!inGroup(member)) { if (!fromWaitlist) await say(T.notMember); await this.store.put(id, { waitlisted: false }); return 'not-member'; }

    const staffRole = this.staffRoleFor(id, member);
    const profile = {
      tgUsername: user.username ? `@${user.username}` : (rec?.tgUsername ?? ''),
      tgName: fullName(user) || rec?.tgName || '',
      tgStatus: member.status,
      staffRole,
    };

    if (rec?.state === 'issued') {
      if (rec.codeExpiresAt > this.now()) {
        await this.store.put(id, { ...profile, waitlisted: false });
        await say(T.code({ ...rec, tgUsername: profile.tgUsername }), { buttons: BUTTONS.create(this.settings.webUrl, rec.code) });
        return 'resent';
      }
      // Ran out. If it was used after all, the next check links it.
      if (!await this.store.dropUnusedInvite(rec.code)) {
        if (!fromWaitlist) await say(T.checking);
        this.tick();
        return 'checking';
      }
      rec = await this.store.put(id, { state: 'expired', expiredAt: this.now() });
    }

    if (!await this.waveAllows(id, user.username, staffRole)) {
      await this.store.put(id, { ...profile, waitlisted: true, waitlistedAt: rec?.waitlistedAt ?? this.now() });
      if (!fromWaitlist) await say(T.notOpen);
      return 'waitlisted';
    }
    if (!staffRole && !this.isOwner(id) &&
        await this.store.countIssuedSince(this.now() - HOUR) >= this.settings.maxCodesPerHour) {
      await this.store.put(id, { ...profile, waitlisted: true, waitlistedAt: rec?.waitlistedAt ?? this.now() });
      if (!fromWaitlist) await say(T.busy);
      return 'waitlisted';
    }

    const code = await this.makeInvite();
    const now = this.now();
    rec = await this.store.put(id, {
      ...profile,
      state: 'issued', code, codeIssuedAt: now, codeExpiresAt: now + this.settings.codeTtlDays * DAY,
      waitlisted: false, vofUserId: null,
    });
    const intro = fromWaitlist ? `${T.waitlistOpen}\n\n` : rec.expiredAt ? `${T.expired}\n\n` : '';
    await say(intro + T.code(rec), { buttons: BUTTONS.create(this.settings.webUrl, code) });
    this.log.info(`Code issued to ${id} ${profile.tgUsername}${staffRole ? ` (${staffRole})` : ''}`);
    return 'issued';
  }

  async makeInvite() {
    for (let i = 0; ; i++) {
      const code = newCode();
      try {
        await this.store.createInvite(code);
        return code;
      } catch (e) {
        if (i >= 4) throw e; // a clash with an existing code is astronomically rare
      }
    }
  }

  // ------------------------------------------------------------ the regular check

  /** Link new accounts, finish members who joined the server, drop old codes,
   *  serve the waitlist and update the counter. Runs every CHECK_SECONDS. */
  async tick() {
    if (this.ticking) return this.ticking;
    this.ticking = this.#tick().finally(() => { this.ticking = null; });
    return this.ticking;
  }

  async #tick() {
    const step = async (name, fn) => {
      try { await fn(); } catch (e) { this.log.error(`${name} failed: ${e.stack ?? e.message}`); }
    };
    await step('linking', () => this.linkClaims());
    await step('joins', () => this.finishJoined());
    await step('expiry', () => this.expireCodes());
    await step('waitlist', () => this.serveWaitlist());
    await step('counter', () => this.refreshCounter());
    if (this.now() - (this.state.staffAt ?? 0) > HOUR) await step('staff list', () => this.refreshStaff());
  }

  async linkClaims() {
    const issued = await this.store.inState('issued', 2000);
    if (!issued.length) return;
    const claims = await this.store.claims(issued.map(r => r.code));
    for (const rec of issued) {
      const accountId = claims.get(rec.code);
      if (accountId) await this.linkClaim(rec, accountId);
    }
  }

  async linkClaim(rec, accountId) {
    const made = ulidTime(accountId);
    const other = await this.store.byVofUser(accountId);
    const reused = made !== null && made < rec.codeIssuedAt - CLOCK_SLACK;
    if (reused || (other && other._id !== rec._id)) {
      await this.store.put(rec._id, { state: 'mismatch', mismatchVofUserId: accountId, mismatchAt: this.now() });
      await this.tg.sendMessage(rec._id, T.mismatch).catch(e => this.log.warn(`DM ${rec._id}: ${e.message}`));
      await this.alertStaff(`Telegram ${rec.tgUsername || rec.tgName} (id ${rec._id}) used their code with an email that already had VOF account ${accountId}` +
        `${other ? ` (already linked to Telegram id ${other._id})` : ''}. If that account is theirs, send me: /link ${rec._id} ${accountId}`);
      return;
    }
    await this.store.put(rec._id, { state: 'claimed', vofUserId: accountId, claimedAt: this.now() });
    this.log.info(`Linked Telegram ${rec._id} -> VOF ${accountId}`);
    await this.sendClaimed(rec._id).catch(e => this.log.warn(`DM ${rec._id}: ${e.message}`));
  }

  async sendClaimed(tgId) {
    const invite = await this.serverInvite().catch(e => { this.log.warn(`Server invite: ${e.message}`); return ''; });
    await this.tg.sendMessage(tgId, T.claimed(), {
      buttons: invite ? BUTTONS.room(this.settings.webUrl, invite) : BUTTONS.open(this.settings.webUrl),
    });
  }

  async finishJoined() {
    const claimed = await this.store.inState('claimed', 2000);
    if (!claimed.length) return;
    const inServer = await this.store.inServer(this.settings.serverId, claimed.map(r => r.vofUserId));
    for (const rec of claimed) {
      if (inServer.has(rec.vofUserId)) await this.finish(rec);
    }
  }

  async finish(rec) {
    let result;
    try {
      result = await this.assignRoles(rec.vofUserId, rec.staffRole);
    } catch (e) {
      const tries = (rec.roleTries ?? 0) + 1;
      await this.store.put(rec._id, { roleTries: tries });
      this.log.warn(`Roles for ${rec.vofUserId} failed (${tries}): ${e.message}`);
      if (tries === 1 || tries === MAX_ROLE_TRIES) {
        await this.alertStaff(`Couldn't give the Telegram OG role to VOF user ${rec.vofUserId}: ${e.message}`);
      }
      if (tries < MAX_ROLE_TRIES) return;
      result = { ogGiven: false, staffRoleGiven: false };
    }
    await this.store.put(rec._id, { state: 'done', doneAt: this.now(), ogGiven: result.ogGiven, staffRoleGiven: result.staffRoleGiven });
    this.log.info(`Done: Telegram ${rec._id} -> VOF ${rec.vofUserId}${rec.staffRole ? ` (${rec.staffRole})` : ''}`);
    await this.tg.sendMessage(rec._id, T.done({ staffRole: rec.staffRole, staffRoleGiven: result.staffRoleGiven }), {
      buttons: BUTTONS.open(this.settings.webUrl),
    }).catch(e => this.log.warn(`DM ${rec._id}: ${e.message}`));
    if (rec.staffRole && this.settings.staffRoles !== 'off') {
      const role = rec.staffRole === 'admin' ? 'Admin' : 'Moderator';
      const who = `${rec.tgName || ''} ${rec.tgUsername || ''}`.trim();
      await this.alertStaff(result.staffRoleGiven
        ? `Telegram staff ${who} joined VOF (user ${rec.vofUserId}) and was given the ${role} role.`
        : `Telegram staff ${who} joined VOF (user ${rec.vofUserId}). Please give them the ${role} role.`);
    }
  }

  /** Give the OG badge, and the staff role if set up to. */
  async assignRoles(userId, staffRole) {
    const S = this.settings.serverId;
    const og = await this.ogRole();
    const member = await this.vof.request('GET', `/servers/${S}/members/${userId}`);
    const roles = new Set(member?.roles ?? []);
    const base = [...new Set([...roles, og])];
    const staffRoleId = staffRole === 'admin' ? this.settings.adminRoleId : staffRole === 'mod' ? this.settings.modRoleId : '';

    if (this.settings.staffRoles === 'auto' && staffRoleId && !roles.has(staffRoleId)) {
      try {
        await this.vof.request('PATCH', `/servers/${S}/members/${userId}`, { roles: [...base, staffRoleId] });
        return { ogGiven: true, staffRoleGiven: true };
      } catch (e) {
        // The bot's role has to rank above a role to hand it out.
        this.log.warn(`Staff role for ${userId} refused: ${e.message}`);
      }
    }
    if (!roles.has(og)) await this.vof.request('PATCH', `/servers/${S}/members/${userId}`, { roles: base });
    return { ogGiven: true, staffRoleGiven: !!staffRoleId && roles.has(staffRoleId) };
  }

  async expireCodes() {
    const now = this.now();
    for (const rec of await this.store.inState('issued', 2000)) {
      if (rec.codeExpiresAt > now) continue;
      if (await this.store.dropUnusedInvite(rec.code)) {
        await this.store.put(rec._id, { state: 'expired', expiredAt: now });
      }
    }
  }

  async serveWaitlist() {
    if (this.wave === 'closed' || !this.groupId) return;
    const room = this.settings.maxCodesPerHour - await this.store.countIssuedSince(this.now() - HOUR);
    const list = await this.store.waitlist(Math.min(30, Math.max(0, room) + 10));
    for (const rec of list) {
      const allowed = await this.waveAllows(rec._id, rec.tgUsername, rec.staffRole);
      if (!allowed) continue;
      const user = { id: Number(rec._id), username: rec.tgUsername?.replace(/^@/, '') || undefined, first_name: rec.tgName };
      const r = await this.requestCode(user, { fromWaitlist: true });
      if (r === 'waitlisted') break; // over the hourly limit; try again next time
    }
  }

  // ------------------------------------------------------------ VOF side

  async ogRole() {
    if (this.settings.ogRoleId) return this.settings.ogRoleId;
    if (this.state.ogRoleId) return this.state.ogRoleId;
    const S = this.settings.serverId;
    const server = await this.vof.request('GET', `/servers/${S}`);
    const want = this.settings.ogRoleName.toLowerCase();
    let id = Object.entries(server?.roles ?? {}).find(([, r]) => r?.name?.toLowerCase() === want)?.[0];
    if (!id) {
      const made = await this.vof.request('POST', `/servers/${S}/roles`, { name: this.settings.ogRoleName });
      id = made?.id;
      if (!id) throw new Error('VOF did not return the new role');
      await this.vof.request('PATCH', `/servers/${S}/roles/${id}`, { colour: this.settings.ogRoleColour, hoist: false })
        .catch(e => this.log.warn(`OG role colour: ${e.message}`));
      this.log.info(`Made the "${this.settings.ogRoleName}" role ${id}`);
    }
    await this.saveState({ ogRoleId: id });
    return id;
  }

  async serverInvite() {
    if (this.settings.serverInvite) return this.settings.serverInvite;
    if (this.state.serverInvite) return this.state.serverInvite;
    const channel = await this.vof.channelId(this.settings.inviteChannel);
    const inv = await this.vof.request('POST', `/channels/${channel}/invites`);
    const code = inv?._id ?? inv?.code;
    if (!code) throw new Error('VOF did not return an invite code');
    await this.saveState({ serverInvite: code });
    this.log.info(`Made server invite ${code}`);
    return code;
  }

  async vofName(userId) {
    if (!userId) return '';
    try {
      const u = await this.vof.request('GET', `/users/${userId}`);
      return u?.username ? `${u.username}#${u.discriminator ?? ''}`.replace(/#$/, '') : '';
    } catch { return ''; }
  }

  async alertStaff(text) {
    this.log.info(`ALERT ${text}`);
    if (this.settings.alertChannel) {
      if (await this.vof.alert(this.settings.alertChannel, 'Telegram move', text)) return;
    }
    const owners = new Set([...this.settings.ownerIds, ...(this.state.ownerIds ?? [])]);
    for (const id of owners) await this.tg.sendMessage(id, `⚠️ ${esc(text)}`).catch(() => {});
  }

  // ------------------------------------------------------------ group post + counter

  async numbers() {
    const counts = await this.store.counts();
    let total = this.settings.groupSize;
    if (!total && this.groupId) {
      if (!this.sizeAt || this.now() - this.sizeAt > HOUR) {
        try { this.size = await this.tg.getChatMemberCount(this.groupId); this.sizeAt = this.now(); } catch { /* keep last */ }
      }
      total = this.size ?? 0;
    }
    return { moved: counts.done, total, wave: this.wave, counts };
  }

  /** Post the Join VOF message and pin it. threadId = forum topic (null = General);
   *  undefined = the topic used last time. */
  async postJoin({ threadId } = {}) {
    if (!this.groupId) return null;
    if (threadId === undefined) threadId = this.state.joinThreadId ?? null;
    const n = await this.numbers();
    const text = T.joinPost(n);
    const sent = await this.tg.sendMessage(this.groupId, text, {
      buttons: BUTTONS.join(this.botUsername),
      ...(threadId ? { message_thread_id: threadId } : {}),
    });
    await this.tg.pinChatMessage(this.groupId, sent.message_id).catch(e => this.log.warn(`Pin: ${e.message}`));
    await this.saveState({ pinnedId: sent.message_id, pinnedText: text, counterAt: this.now(), joinThreadId: threadId });
    return sent.message_id;
  }

  async refreshCounter({ force = false } = {}) {
    if (!this.state.pinnedId || !this.groupId) return;
    if (!force && this.now() - (this.state.counterAt ?? 0) < this.settings.counterMinutes * 60_000) return;
    const text = T.joinPost(await this.numbers());
    if (text === this.state.pinnedText) { await this.saveState({ counterAt: this.now() }); return; }
    try {
      await this.tg.editMessageText(this.groupId, this.state.pinnedId, text, { buttons: BUTTONS.join(this.botUsername) });
    } catch (e) {
      if (!/not modified/i.test(e.description ?? '')) throw e;
    }
    await this.saveState({ pinnedText: text, counterAt: this.now() });
  }

  /** Who the Telegram staff are, so their names can be reserved on VOF. */
  async refreshStaff() {
    if (!this.groupId) return;
    const admins = await this.tg.getChatAdministrators(this.groupId);
    const staff = admins.filter(a => !a.user?.is_bot).map(a => ({
      id: String(a.user.id), username: a.user.username ?? '', name: fullName(a.user),
    }));
    await this.saveState({ staff, staffAt: this.now() });
  }

  /** Names nobody else may take on VOF, for VOF Guard. */
  async reservedNames() {
    if (!this.settings.reserveNames) return [];
    const linked = await this.store.linked();
    const byTg = new Map(linked.map(m => [m._id, m]));
    const out = [];
    for (const s of this.state.staff ?? []) {
      const owner = byTg.get(s.id)?.vofUserId ?? '';
      if (s.username) out.push({ name: s.username, owner });
      if (s.name) out.push({ name: s.name, owner });
    }
    for (const m of linked) {
      if (m.tgUsername) out.push({ name: m.tgUsername.replace(/^@/, ''), owner: m.vofUserId });
    }
    return out;
  }

  // ------------------------------------------------------------ admin commands

  async statusText() {
    const n = await this.numbers();
    const c = n.counts;
    const hour = await this.store.countIssuedSince(this.now() - HOUR);
    return [
      '<b>VOF move</b>',
      `Wave: <b>${n.wave}</b> (early list: ${await this.store.allowCount()})`,
      `Moved over (in the VOF server): <b>${c.done}</b>${n.total ? ` of ${n.total}` : ''}`,
      `Account made, not in the server yet: ${c.claimed}`,
      `Code sent, no account yet: ${c.issued}`,
      `Waiting for their wave: ${c.waitlist}`,
      `Codes that ran out: ${c.expired}. Used with an existing account: ${c.mismatch}`,
      `Codes in the last hour: ${hour} of ${this.settings.maxCodesPerHour}`,
      this.state.pinnedId ? 'Join post: pinned in the group' : 'Join post: not posted yet (/post)',
    ].join('\n');
  }

  async setWave(w) {
    const wave = String(w ?? '').toLowerCase();
    if (!WAVES.includes(wave)) {
      return `Wave is <b>${this.wave}</b>. Send /wave with one of: closed (nobody yet), staff (Telegram admins), early (staff and the /allow list), all (everyone).`;
    }
    await this.saveState({ wave });
    await this.refreshCounter({ force: true }).catch(e => this.log.warn(`Counter: ${e.message}`));
    this.tick(); // starts serving the waitlist
    const waiting = (await this.store.counts()).waitlist;
    return `✅ Wave is now <b>${wave}</b>.${wave !== 'closed' && waiting ? ` I'm messaging the ${waiting} people waiting whose wave is open, up to ${this.settings.maxCodesPerHour} an hour.` : ''}`;
  }

  async resolve(key) {
    if (!key) return null;
    if (/^\d+$/.test(key)) return this.store.get(key);
    if (ULID_RE.test(key)) return this.store.byVofUser(key);
    return this.store.byUsername(key);
  }

  async findText(key) {
    const rec = await this.resolve(key);
    if (!rec) return 'No record for that. They need to tap Join VOF first.';
    const d = t => (t ? new Date(t).toISOString().slice(0, 16).replace('T', ' ') + ' UTC' : '');
    return [
      `<b>${esc(rec.tgName || '')}</b> ${esc(rec.tgUsername || '')} (Telegram id ${rec._id})`,
      `State: <b>${rec.state ?? 'waiting'}</b>${rec.waitlisted ? ' (on the waitlist)' : ''}`,
      rec.staffRole ? `Telegram staff: ${rec.staffRole}` : '',
      rec.code ? `Code: <code>${esc(rec.code)}</code> sent ${d(rec.codeIssuedAt)}` : '',
      rec.vofUserId ? `VOF user: <code>${rec.vofUserId}</code>` : '',
      rec.mismatchVofUserId ? `Used with existing VOF account: <code>${rec.mismatchVofUserId}</code>` : '',
      rec.doneAt ? `Moved over ${d(rec.doneAt)}` : '',
    ].filter(Boolean).join('\n');
  }

  async reset(key) {
    const rec = await this.resolve(key);
    if (!rec) return 'No record for that.';
    if (rec.state === 'issued' && rec.code) await this.store.dropUnusedInvite(rec.code);
    await this.store.put(rec._id, { state: 'expired', expiredAt: this.now(), vofUserId: null, waitlisted: false });
    return `✅ Reset ${esc(rec.tgUsername || rec._id)}. They can tap Join VOF for a new code. (Roles they already have on VOF stay.)`;
  }

  async manualLink(key, vofUserId, by) {
    if (!key || !ULID_RE.test(vofUserId ?? '')) return 'Send /link followed by their @username or Telegram id, then their VOF user id (26 letters and numbers).';
    let rec = await this.resolve(key);
    if (!rec && /^\d+$/.test(key)) rec = await this.store.put(key, { tgUsername: '', tgName: '' });
    if (!rec) return 'No record for that @username. Use their Telegram id, or ask them to tap Join VOF first.';
    const other = await this.store.byVofUser(vofUserId);
    if (other && other._id !== rec._id) return `That VOF account is already linked to Telegram id ${other._id}. /reset that one first.`;
    let staffRole = rec.staffRole ?? null;
    if (this.groupId) {
      try { staffRole = this.staffRoleFor(rec._id, await this.tg.getChatMember(this.groupId, rec._id)); } catch { /* keep */ }
    }
    await this.store.put(rec._id, { state: 'claimed', vofUserId, claimedAt: this.now(), linkedBy: String(by.id), staffRole, waitlisted: false });
    this.tick();
    return `✅ Linked. Once VOF user ${vofUserId} is in the MarkZ server they get the Telegram OG badge${staffRole ? ` and the ${staffRole} role` : ''}.`;
  }
}
