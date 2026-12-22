// The moderation bot itself: applies the limits, welcomes people, keeps notes,
// answers staff commands and reports to the staff channel.

import { DEFAULT_WELCOME } from './config.mjs';
import { Limits } from './limits.mjs';
import { ALL, can, isStaff, permissionsOf } from './perms.mjs';
import { BadWords, cleanEntry } from './words.mjs';

const MENTION = /<@([0-9A-HJKMNP-TV-Z]{26})>/;
const NOTE_NAME = /^[\p{L}\p{N}_-]{1,32}$/u;
const MAX_MUTE_MIN = 28 * 24 * 60;

/** "10m", "2h", "1d" (a bare number is minutes) -> minutes, or null. */
export function parseMinutes(s) {
  const m = /^(\d{1,5})(m|h|d)?$/i.exec(String(s ?? ''));
  if (!m) return null;
  return Number(m[1]) * { m: 1, h: 60, d: 1440 }[(m[2] ?? 'm').toLowerCase()];
}

export function minutesText(min) {
  const [n, unit] = min % 1440 === 0 ? [min / 1440, 'day'] : min % 60 === 0 ? [min / 60, 'hour'] : [min, 'minute'];
  return `${n} ${unit}${n === 1 ? '' : 's'}`;
}

/** When a message was posted: its id starts with the time (ULID). */
export function idTime(id) {
  let t = 0;
  for (const c of String(id).slice(0, 10)) t = t * 32 + '0123456789ABCDEFGHJKMNPQRSTVWXYZ'.indexOf(c);
  return t;
}

const SWEEP_DELAY_MS = 5000;
const LANGUAGE_NOTICE_MS = 5 * 60_000;

const seconds = n => `${n} second${n === 1 ? '' : 's'}`;

export class Moderator {
  /**
   * @param {object} o
   * @param {object} o.settings from loadSettings()
   * @param {VofClient} o.vof   posts messages
   * @param {VofClient} [o.act] mutes and deletes; its own client, so a mute never waits behind posts
   * @param {ModState} o.state
   */
  constructor({ settings, vof, act = vof, state, log = console, now = () => Date.now(), setTimer = setTimeout }) {
    Object.assign(this, { settings, vof, act, state, log, now, setTimer });
    this.limits = new Limits(settings);
    this.words = new BadWords(state.data.badWords);
    this.languageNotice = new Map(); // user id -> time of the last "keep it clean" notice
    this.mutedUntil = new Map(); // user id -> time; catches messages already on their way
    this.warned = new Map(); // user id -> time of the last repeat warning
    this.members = new Map(); // user id -> {at, member}, only for messages that came without one
    this.noteUse = new Map(); // channel:note -> time
    this.joiners = [];
    this.welcomeTimer = null;
    this.lastWelcome = 0;
  }

  async init() {
    this.botId = (await this.vof.me())._id;
    await this.refresh();
    // Find the channels now, so the first alert doesn't have to wait for it.
    for (const name of [this.settings.alertChannel, this.settings.welcomeChannel, this.settings.rulesChannel]) {
      await this.vof.channelId(name).catch(e => this.log.warn(e.message.split('\n')[0]));
    }
    return this;
  }

  /** Re-read the server's roles, so role changes in the app take effect here. */
  async refresh() {
    this.server = await this.vof.request('GET', `/servers/${this.settings.serverId}`);
  }

  async onEvent(e) {
    const S = this.settings.serverId;
    if (e.type === 'Message') return this.onMessage(e);
    if (e.type === 'MessageUpdate') return this.onEdit(e);
    if (e.type === 'ServerMemberJoin' && e.id === S) return this.onJoin(e.member?._id?.user ?? e.user);
    if (e.type === 'ServerMemberLeave' && e.id === S) {
      this.joiners = this.joiners.filter(id => id !== e.user);
      return undefined;
    }
    if (e.type === 'ServerMemberUpdate' && e.id?.server === S) this.members.delete(e.id.user);
    // A mute lifted in the app counts too, not only /unmute.
    if (e.type === 'ServerMemberUpdate' && e.id?.server === S && e.clear?.includes('Timeout')) this.mutedUntil.delete(e.id.user);
    // The list of the server's channels changed
    if (e.type === 'ChannelCreate' && e.server === S) return this.refresh();
    if (/^Server(Update|RoleUpdate|RoleDelete|RoleRanksUpdate)$/.test(e.type) && e.id === S) return this.refresh();
    return undefined;
  }

  // ── Messages ──────────────────────────────────────────────────────────────

  async onMessage(m) {
    if (m.system || m.webhook || m.author === this.botId || m.user?.bot) return;
    if (m.member ? m.member._id?.server !== this.settings.serverId : !this.server.channels?.includes(m.channel)) return; // a DM or another server
    // Stoat leaves the member out of messages sent by instance admins ("privileged"
    // accounts). They can do everything in the app, so they can here too.
    const member = m.member ?? await this.fetchMember(m.author);
    if (!member) return;
    const perms = m.user?.privileged ? ALL : permissionsOf(this.server, m.author, member.roles);

    if (await this.onCommand(m, perms)) return;
    if (isStaff(perms)) return;

    const at = this.now();
    if ((this.mutedUntil.get(m.author) ?? 0) > at) {
      await this.remove([{ id: m._id, channel: m.channel }]);
      return;
    }

    const hit = this.limits.check({
      id: m._id, channel: m.channel, user: m.author, content: m.content, at,
      mentions: (m.mentions?.length ?? 0) + (m.role_mentions?.length ?? 0),
      isNew: this.isNew(member),
    });
    if (!hit) {
      const word = this.badWord(m.content);
      if (word) await this.onBadWord(m, word);
      return;
    }
    if (hit.kind === 'copies') return void await this.onCopies(m, hit);
    if (hit.kind === 'repeat' && !this.wasWarned(m.author, at)) return void await this.warnRepeat(m, hit);
    await this.mute({ ...m, member }, hit);
  }

  /** Someone edited a message: only the language is checked, so an edit can't get around it. */
  async onEdit(e) {
    const word = this.badWord(e.data?.content);
    if (!word || !this.server.channels?.includes(e.channel)) return;
    // The event doesn't say whose message it is.
    const m = await this.act.request('GET', `/channels/${e.channel}/messages/${e.id}`).catch(() => null);
    if (!m || m.system || m.webhook || m.author === this.botId) return;
    const user = await this.act.request('GET', `/users/${m.author}`).catch(() => null);
    if (user?.bot || user?.privileged) return;
    const member = await this.fetchMember(m.author);
    if (!member || isStaff(permissionsOf(this.server, m.author, member.roles))) return;
    await this.onBadWord({ ...m, content: e.data.content, user: user ?? undefined }, word);
  }

  badWord(content) {
    return this.state.data.badWords.on ? this.words.find(content) : null;
  }

  /** Swearing: remove it and say why. Never a mute. */
  async onBadWord(m, word) {
    await this.remove([{ id: m._id, channel: m.channel }]);
    const now = this.now();
    // One notice per member every few minutes, so the reminders don't fill the room.
    if (this.settings.enforce && now - (this.languageNotice.get(m.author) ?? -Infinity) >= LANGUAGE_NOTICE_MS) {
      this.languageNotice.set(m.author, now);
      await this.say(m.channel, `<@${m.author}>, please keep it clean here. I removed your message because of the language.`);
    }
    await this.alert(`🧼 ${this.who(m)} used a word on the bad-word list`, m,
      `${this.settings.enforce ? 'Message removed. Not muted.' : 'Watch only: nothing was removed.'} Matched: \`${word}\``);
  }

  /** Look up a member, remembered for a minute because Stoat limits these requests. */
  async fetchMember(userId) {
    const known = this.members.get(userId);
    if (known && this.now() - known.at < 60_000) return known.member;
    const member = await this.act.request('GET', `/servers/${this.settings.serverId}/members/${userId}`)
      .catch(e => { this.log.warn(`Could not look up member ${userId}: ${e.message}`); return null; });
    if (member) this.members.set(userId, { at: this.now(), member });
    return member;
  }

  isNew(member) {
    const joined = Date.parse(member.joined_at);
    if (!(this.now() - joined < this.settings.newHours * 3600_000)) return false;
    return !(member.roles ?? []).some(id => this.settings.trustedRoles.includes(
      // Role names may carry an emoji ("✅ Verified")
      (this.server.roles?.[id]?.name ?? '').toLowerCase().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '')));
  }

  wasWarned(userId, at) {
    return at - (this.warned.get(userId) ?? -Infinity) < this.settings.repeatMinutes * 60_000;
  }

  /** First time someone repeats themselves: keep one copy, explain, no mute. */
  async warnRepeat(m, hit) {
    this.warned.set(m.author, this.now());
    const extra = hit.messages.slice(1);
    await this.remove(extra);
    if (this.settings.enforce) {
      await this.say(m.channel, `<@${m.author}>, please post the same message only once. I kept the first one and removed the extra copies.`);
    }
    await this.alert(`🔁 ${this.who(m)} posted the same message ${hit.count} times`, m,
      this.settings.enforce ? 'Extra copies removed and a warning posted. Not muted.' : 'Watch only: nothing was removed.');
  }

  async mute(m, hit) {
    const reasons = {
      flood: `sent ${hit.count} messages within ${seconds(this.isNew(m.member) ? this.settings.newFloodSeconds : this.settings.floodSeconds)}`,
      repeat: `kept posting the same message (${hit.count} times)`,
      mentions: `tagged ${hit.count} people in one message as a new member`,
    };
    const why = reasons[hit.kind];
    this.limits.forget(m.author);

    if (!this.settings.enforce) {
      await this.alert(`👀 ${this.who(m)} ${why}`, m, 'Watch only: nobody was muted.');
      return;
    }

    const now = this.now();
    // Set before the API call: more of the flood arrives while we wait for it.
    this.mutedUntil.set(m.author, now + 60_000);
    const strikes = this.state.strike(m.author, now, this.settings.strikeDays * 86400_000);
    const steps = this.settings.muteMinutes;
    const minutes = steps[Math.min(strikes, steps.length) - 1];
    let muted = true;
    try {
      await this.setTimeout(m.author, minutes, `Moderation bot: ${why}`);
    } catch (e) {
      muted = false;
      this.mutedUntil.delete(m.author);
      this.log.warn(`Could not mute ${m.author}: ${e.message}`);
    }
    await this.remove(hit.messages);
    if (hit.kind === 'flood') this.sweepLater(m.author, hit.messages, now, this.now());
    if (muted) {
      await this.say(m.channel, `🔇 <@${m.author}> is muted for ${minutesText(minutes)} (${{
        flood: 'too many messages too fast', repeat: 'repeating the same message', mentions: 'tagging too many people',
      }[hit.kind]}). If this was a mistake, a moderator can undo it.`);
    }
    await this.alert(`${muted ? '🔇' : '⚠️'} ${this.who(m)} ${why}`, m, muted
      ? `Muted for ${minutesText(minutes)}${strikes > 1 ? ` (time ${strikes} in ${this.settings.strikeDays} days)` : ''}. To undo: \`/unmute ${m.author}\``
      : 'I could NOT mute them. Please check them now, and check that my role sits above theirs and has Timeout Members.');
  }

  /**
   * Look again a few seconds after a flood and remove anything of theirs that is
   * still there: messages that crossed with the mute, or that we never heard about.
   */
  sweepLater(userId, messages, floodAt, mutedAt) {
    const from = floodAt - this.settings.floodCleanSeconds * 1000;
    const to = mutedAt + 1000; // nothing they post after an early /unmute
    this.setTimer(() => {
      this.sweep(userId, new Set(messages.map(x => x.channel)), from, to)
        .catch(e => this.log.warn(`Clean-up after a flood failed: ${e.message}`));
    }, SWEEP_DELAY_MS);
  }

  async sweep(userId, channels, from, to) {
    for (const channel of channels) {
      const left = (await this.act.recent(channel, 100))
        .filter(x => x.author === userId && idTime(x._id) >= from && idTime(x._id) <= to)
        .map(x => ({ id: x._id, channel }));
      if (!left.length) continue;
      this.log.info(`Clean-up: removing ${left.length} leftover message(s) of ${userId}`);
      await this.remove(left);
    }
  }

  /** The same long text from several new accounts: likely one person behind them. */
  async onCopies(m, hit) {
    await this.remove(hit.messages);
    if (hit.messages.length === 1) return; // already reported; this is one more copy
    await this.alert(`🚨 ${hit.users.length} new members posted the same message`, m,
      `Accounts: ${hit.users.map(id => `<@${id}>`).join(' ')}\n${this.settings.enforce ? 'The copies were removed. Nobody was muted: please look at these accounts.' : 'Watch only: nothing was removed.'}`);
  }

  // ── Doing things ──────────────────────────────────────────────────────────

  who(m) {
    const u = m.user;
    return u ? `${u.username}#${u.discriminator}` : m.author;
  }

  async setTimeout(userId, minutes, reason) {
    const until = this.now() + minutes * 60_000;
    // Audit log header: plain ASCII, at most 512 bytes.
    const headers = { 'X-Audit-Log-Reason': reason.replace(/[^\x20-\x7e]/g, '?').slice(0, 500) };
    await this.act.request('PATCH', `/servers/${this.settings.serverId}/members/${userId}`,
      { timeout: new Date(until).toISOString() }, headers);
    this.mutedUntil.set(userId, until);
  }

  /** Delete messages, grouped by channel. A failure is logged, never thrown. */
  async remove(messages) {
    if (!this.settings.enforce) return;
    const byChannel = new Map();
    for (const { id, channel } of messages) byChannel.set(channel, [...(byChannel.get(channel) ?? []), id]);
    for (const [channel, ids] of byChannel) {
      try {
        if (ids.length === 1) await this.act.request('DELETE', `/channels/${channel}/messages/${ids[0]}`);
        else await this.act.request('DELETE', `/channels/${channel}/messages/bulk`, { ids: ids.slice(-100) });
      } catch (e) {
        if (e.status !== 404) this.log.warn(`Could not delete ${ids.length} message(s) in ${channel}: ${e.message}`);
      }
    }
  }

  async say(channel, content, opts = {}) {
    try {
      return await this.vof.send(channel, { content, ...opts });
    } catch (e) {
      this.log.warn(`Could not post in ${channel}: ${e.message}`);
      return [];
    }
  }

  async alert(title, m, note) {
    this.log.info(title);
    const text = String(m.content ?? '').replace(/```/g, "'''").trim();
    const sample = text ? `\n\`\`\`\n${text.length > 400 ? text.slice(0, 400) + '…' : text}\n\`\`\`` : '';
    await this.say(this.settings.alertChannel, `**${title}** in <#${m.channel}>${sample}\n${note}`);
  }

  // ── Welcome ───────────────────────────────────────────────────────────────

  onJoin(userId) {
    if (!userId || userId === this.botId || !this.state.data.welcome.on) return;
    if (!this.joiners.includes(userId)) this.joiners.push(userId);
    if (this.welcomeTimer) return;
    const { welcomeDelaySeconds, welcomeGapMinutes } = this.settings;
    const wait = Math.max(welcomeDelaySeconds * 1000, this.lastWelcome + welcomeGapMinutes * 60_000 - this.now());
    this.welcomeTimer = this.setTimer(() => {
      this.welcomeTimer = null;
      this.sendWelcome().catch(e => this.log.warn(`Welcome failed: ${e.message}`));
    }, wait);
  }

  async sendWelcome() {
    const ids = this.joiners.splice(0);
    const w = this.state.data.welcome;
    if (!ids.length || !w.on) return;
    const max = this.settings.welcomeMaxNames;
    const people = [];
    let shown = 0;
    // Look up only the people we name; bots that were added don't get a welcome.
    for (const id of ids) {
      if (shown === max) break;
      shown++;
      const user = await this.vof.request('GET', `/users/${id}`).catch(() => null);
      if (!user?.bot) people.push(id);
    }
    if (!people.length) return;
    this.lastWelcome = this.now();
    const sent = await this.say(this.settings.welcomeChannel, await this.welcomeText(people, ids.length - shown));
    if (!sent[0]?._id) return;
    const old = w.lastId;
    w.lastId = sent[0]._id;
    this.state.save();
    // Only the newest welcome stays, so the room isn't a wall of them.
    if (old) await this.vof.remove(this.settings.welcomeChannel, old).catch(() => {});
  }

  async welcomeText(ids, more = 0) {
    const names = ids.map(id => `<@${id}>`);
    if (more > 0) names.push(`${more} more new member${more === 1 ? '' : 's'}`);
    const all = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0];
    const rules = await this.vof.channelId(this.settings.rulesChannel).then(id => `<#${id}>`, () => 'the rules');
    const values = { names: all, server: this.server.name, rules };
    return (this.state.data.welcome.text ?? DEFAULT_WELCOME).replace(/\{(names|server|rules)\}/g, (_, k) => values[k]);
  }

  // ── Commands ──────────────────────────────────────────────────────────────

  /** Returns true if the message was a command that was dealt with. */
  async onCommand(m, perms) {
    const content = (m.content ?? '').trim();
    const reply = text => this.say(m.channel, text, { replyTo: m._id });

    const tag = /^#([\p{L}\p{N}_-]{1,32})$/u.exec(content);
    if (tag) return this.showNote(m, tag[1], perms);

    const parsed = /^\/([a-z]+)(?:\s+([\s\S]*))?$/i.exec(content);
    if (!parsed) return false;
    const cmd = parsed[1].toLowerCase();
    const rest = (parsed[2] ?? '').trim();

    if (cmd === 'get') return this.showNote(m, rest.replace(/^#/, ''), perms);
    if (cmd === 'notes') {
      if (!isStaff(perms) && !this.offCooldown(`${m.channel}:/notes`)) return false;
      const names = Object.keys(this.state.data.notes).sort();
      await reply(names.length ? `Saved notes: ${names.map(n => `\`${n}\``).join(', ')}\nShow one with \`/get name\`.` : 'No notes saved yet.');
      return true;
    }

    const NEEDS = {
      save: 'ManageMessages', clear: 'ManageMessages', welcome: 'ManageMessages', badwords: 'ManageMessages',
      mute: 'TimeoutMembers', unmute: 'TimeoutMembers', slow: 'ManageChannel', modhelp: null,
    };
    if (!Object.hasOwn(NEEDS, cmd) || !isStaff(perms)) return false;
    if (NEEDS[cmd] && !can(perms, NEEDS[cmd])) {
      await reply(`Your role doesn't have the permission for \`/${cmd}\`.`);
      return true;
    }
    try {
      await reply(await this[`cmd_${cmd}`](m, rest));
    } catch (e) {
      this.log.warn(`/${cmd} failed: ${e.message}`);
      await reply(`That didn't work: ${e.message.split('\n')[0].slice(0, 300)}`);
    }
    return true;
  }

  offCooldown(key, ms = 15_000) {
    const now = this.now();
    if (now - (this.noteUse.get(key) ?? -Infinity) < ms) return false;
    this.noteUse.set(key, now);
    return true;
  }

  async showNote(m, name, perms) {
    const key = name.toLowerCase();
    const note = Object.hasOwn(this.state.data.notes, key) ? this.state.data.notes[key] : null;
    // A member's repeat request is ignored here, so it counts toward the limits.
    if (!note || (!isStaff(perms) && !this.offCooldown(`${m.channel}:${key}`))) return false;
    await this.say(m.channel, note.text, { replyTo: m._id });
    return true;
  }

  repliedTo(m) {
    const id = m.replies?.[0];
    return id ? this.vof.request('GET', `/channels/${m.channel}/messages/${id}`) : null;
  }

  async cmd_save(m, rest) {
    const [, name, text] = /^#?(\S+)(?:\s+([\s\S]+))?$/.exec(rest) ?? [];
    if (!name || !NOTE_NAME.test(name)) return 'Use `/save name text`, or reply to a message with `/save name`. Names can have letters, numbers, - and _.';
    const body = text ?? (await this.repliedTo(m))?.content;
    if (!body) return 'There is no text to save. Use `/save name text`, or reply to a message that has text.';
    const key = name.toLowerCase();
    const existed = Object.hasOwn(this.state.data.notes, key);
    this.state.data.notes[key] = { text: body, by: m.author, at: this.now() };
    this.state.save();
    return `${existed ? 'Updated' : 'Saved'} \`${key}\`. Anyone can show it with \`/get ${key}\` or \`#${key}\`.`;
  }

  async cmd_clear(m, rest) {
    const key = rest.replace(/^#/, '').toLowerCase();
    if (!key || !Object.hasOwn(this.state.data.notes, key)) return 'No note with that name. See them all with `/notes`.';
    delete this.state.data.notes[key];
    this.state.save();
    return `Deleted the note \`${key}\`.`;
  }

  async cmd_welcome(m, rest) {
    const w = this.state.data.welcome;
    const [, sub, text] = /^(\S*)\s*([\s\S]*)$/.exec(rest);
    switch (sub.toLowerCase()) {
      case 'on': case 'off':
        w.on = sub.toLowerCase() === 'on';
        if (!w.on) this.joiners = [];
        this.state.save();
        return `Welcome messages are ${w.on ? 'on' : 'off'}.`;
      case 'set':
        if (!text) return 'Use `/welcome set` followed by the message. `{names}`, `{server}` and `{rules}` are filled in.';
        if (!text.includes('{names}')) return 'Please put `{names}` where the new members should be named.';
        w.text = text;
        this.state.save();
        return 'Saved the new welcome message. `/welcome` shows it.';
      case 'reset':
        w.text = null;
        this.state.save();
        return 'Back to the standard welcome message.';
      default:
        return `Welcome messages are ${w.on ? 'on' : 'off'}. This is how it looks:\n\n${await this.welcomeText([m.author])}\n\nChange it with \`/welcome set ...\`, \`/welcome reset\`, \`/welcome on\` or \`/welcome off\`.`;
    }
  }

  async cmd_badwords(m, rest) {
    const w = this.state.data.badWords;
    const [, sub, args] = /^(\S*)\s*([\s\S]*)$/.exec(rest);
    const show = list => list.map(x => `\`${x}\``).join(', ');
    const action = sub.toLowerCase();
    if (action === 'on' || action === 'off') {
      w.on = action === 'on';
      this.state.save();
      return `The bad-word filter is ${action}.`;
    }
    if (action === 'add' || action === 'remove') {
      const given = args.split(/[\s,]+/).filter(Boolean);
      const entries = given.map(cleanEntry);
      if (!given.length || entries.includes(null)) {
        return `Use \`/badwords ${action} word\`. Letters only, at least 3. \`word*\` also catches longer words that start with it.`;
      }
      const changed = entries.flatMap(x => (action === 'add' ? this.words.add(x) : this.words.remove(x)));
      this.state.save();
      if (!changed.length) return action === 'add' ? 'That is already on the list.' : 'That is not on the list.';
      return `${action === 'add' ? 'Added' : 'Removed'}: ${show(changed)}`;
    }
    return [
      `The bad-word filter is ${w.on ? 'on' : 'off'}. It uses a standard list of strong swear words and slurs, including common ways to disguise them.`,
      `Added by staff: ${w.added.length ? show(w.added) : 'none'}`,
      `Taken off the standard list: ${w.off.length ? show(w.off) : 'none'}`,
      'Change it with `/badwords add word`, `/badwords remove word`, `/badwords on` or `/badwords off`. Best done in the staff channel.',
    ].join('\n');
  }

  /** The member a command is about: a tag, an id, or the author of the message replied to. */
  async target(m, rest) {
    const tagged = MENTION.exec(rest) ?? /(?:^|\s)([0-9A-HJKMNP-TV-Z]{26})(?=\s|$)/.exec(rest);
    if (tagged) return { id: tagged[1], rest: rest.replace(tagged[0], ' ').trim() };
    return { id: (await this.repliedTo(m))?.author ?? null, rest };
  }

  async cmd_mute(m, rest) {
    const t = await this.target(m, rest);
    if (!t.id) return 'Use `/mute @name 1h reason`, or reply to their message with `/mute 1h`. Times: 10m, 2h, 1d.';
    const [first = '', ...words] = t.rest.split(/\s+/);
    const given = parseMinutes(first);
    const minutes = given ?? 60;
    if (minutes < 1 || minutes > MAX_MUTE_MIN) return 'A mute can be from 1 minute to 28 days.';
    const reason = (given === null ? t.rest : words.join(' ')).trim();
    try {
      await this.setTimeout(t.id, minutes, `Muted by ${this.who(m)}${reason ? `: ${reason}` : ''}`);
    } catch (e) {
      if (e.type === 'IsElevated' || e.type === 'NotElevated') return "I can't mute staff.";
      throw e;
    }
    await this.alert(`🔇 ${this.who(m)} muted a member for ${minutesText(minutes)}`, { channel: m.channel },
      `Member: <@${t.id}>${reason ? `\nReason: ${reason}` : ''}`);
    return `<@${t.id}> is muted for ${minutesText(minutes)}.`;
  }

  async cmd_unmute(m, rest) {
    const t = await this.target(m, rest);
    if (!t.id) return 'Use `/unmute @name`, or reply to their message with `/unmute`.';
    await this.act.request('PATCH', `/servers/${this.settings.serverId}/members/${t.id}`, { remove: ['Timeout'] });
    this.mutedUntil.delete(t.id);
    this.warned.delete(t.id);
    this.limits.forget(t.id);
    this.state.clearStrikes(t.id);
    return `<@${t.id}> can talk again. Their earlier strikes are cleared.`;
  }

  async cmd_slow(m, rest) {
    const off = /^(off|0)$/i.test(rest);
    const secs = off ? 0 : /^\d{1,5}s?$/i.test(rest) ? parseInt(rest, 10) : (parseMinutes(rest) ?? NaN) * 60;
    if (!(secs >= 0 && secs <= 21600)) return 'Use `/slow 30` (seconds), `/slow 5m` or `/slow off`. The most is 6h.';
    await this.act.request('PATCH', `/channels/${m.channel}`, { slowmode: secs });
    return secs ? `Slow mode is on here: one message every ${secs % 60 ? seconds(secs) : minutesText(secs / 60)} per member.` : 'Slow mode is off here.';
  }

  async cmd_modhelp() {
    return [
      '**Moderation commands** (staff only, except the first two)',
      '`/notes` lists saved notes',
      '`/get name` or `#name` shows a note',
      '`/save name text` saves a note (or reply to a message with `/save name`)',
      '`/clear name` deletes a note',
      '`/mute @name 1h reason` mutes someone (or reply to their message with `/mute 1h`)',
      '`/unmute @name` lets them talk again',
      '`/slow 30` turns on slow mode in this channel, `/slow off` turns it off',
      '`/welcome` shows the welcome message and how to change it',
      '`/badwords` shows the bad-word filter and how to change it',
    ].join('\n');
  }
}
