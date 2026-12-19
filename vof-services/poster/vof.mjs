// VOF poster: the one place every VOF bot posts to chat.joinvof.com from.
//
// Talks to the Stoat API (v0.16.5) with a bot token. Handles long text (split by
// bytes), embeds, file uploads, posting under another name (masquerade), rate
// limits, retries without double-posting, and finding channels by name.
// No dependencies beyond Node.js 20+.

import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { basename } from 'node:path';
import { byteLength, clipChars, splitText } from './text.mjs';

export * from './text.mjs';
export { SeenStore } from './seen.mjs';

export const DEFAULT_API = 'https://chat.joinvof.com/api';

/** Stoat limits (features.limits in Revolt.toml, and the API's validators). */
export const LIMITS = {
  messageBytes: 2000, // content + embed descriptions, in UTF-8 bytes
  embeds: 5,
  attachments: 5,
  embedTitle: 100,
  embedUrl: 256,
  masqueradeName: 32,
  masqueradeAvatar: 256,
};

const FLAG_SILENT = 1;
const FLAG_MENTION_EVERYONE = 2;
const ULID = /^[0-9A-HJKMNP-TV-Z]{26}$/;
const COLOUR = /^(#[0-9a-fA-F]{3,8}|[a-zA-Z]+|(rgb|hsl)a?\(.+\))$/;

export class VofError extends Error {
  constructor(message, { status = 0, type = null, body = null, hint = null } = {}) {
    super(hint ? `${message}\n${hint}` : message);
    this.name = 'VofError';
    this.status = status;
    this.type = type;
    this.body = body;
    this.hint = hint;
  }
}

const sleepMs = ms => new Promise(r => setTimeout(r, ms));

export class VofClient {
  /**
   * @param {object} o
   * @param {string} o.token       bot token (default env VOF_BOT_TOKEN)
   * @param {string} [o.apiUrl]    default env VOF_API_URL or https://chat.joinvof.com/api
   * @param {string} [o.autumnUrl] file server, default apiUrl with /api -> /autumn
   * @param {string} [o.serverId]  MarkZ server id, needed to find channels by name (env VOF_SERVER_ID)
   * @param {number} [o.maxBytes]  per-message cap, default 2000 (env VOF_MESSAGE_LIMIT)
   * @param {string} [o.name]      bot name used in logs and alerts
   */
  constructor(o = {}) {
    const env = o.env ?? process.env;
    this.token = o.token ?? env.VOF_BOT_TOKEN;
    this.apiUrl = (o.apiUrl ?? env.VOF_API_URL ?? DEFAULT_API).replace(/\/+$/, '');
    this.autumnUrl = (o.autumnUrl ?? env.VOF_AUTUMN_URL ?? this.apiUrl.replace(/\/api$/, '/autumn')).replace(/\/+$/, '');
    this.serverId = o.serverId ?? env.VOF_SERVER_ID ?? null;
    this.maxBytes = Number(o.maxBytes ?? env.VOF_MESSAGE_LIMIT ?? LIMITS.messageBytes);
    this.name = o.name ?? 'vof-bot';
    this.userAgent = o.userAgent ?? `vof-poster/0.1 (${this.name})`;
    this.fetch = o.fetch ?? globalThis.fetch;
    this.sleep = o.sleep ?? sleepMs;
    this.log = o.log ?? console;
    this.maxRateWaitMs = o.maxRateWaitMs ?? 120_000;
    this.channelCache = new Map(); // lowercase name / id -> {id, name}
    this.queue = Promise.resolve(); // requests go out one at a time
    this.pauseUntil = 0;
  }

  // ------------------------------------------------------------------ HTTP

  /** One API call. Returns parsed JSON (or null). Throws VofError. Retries 429s,
   *  5xx and network errors. Requests from one client run one at a time. */
  request(method, path, body, headers = {}) {
    const run = () => this.#request(method, path, body, headers);
    const p = this.queue.then(run, run);
    this.queue = p.catch(() => {});
    return p;
  }

  async #request(method, path, body, headers, url = this.apiUrl + path) {
    if (!this.token) throw new VofError('No bot token. Set VOF_BOT_TOKEN.');
    let hadTransientFailure = false;
    for (let attempt = 1; ; attempt++) {
      const wait = this.pauseUntil - Date.now();
      if (wait > 0) await this.sleep(wait);

      const h = { 'x-bot-token': this.token, 'User-Agent': this.userAgent, ...headers };
      let payload;
      if (body instanceof FormData) payload = body;
      else if (body !== undefined) { payload = JSON.stringify(body); h['Content-Type'] = 'application/json'; }

      let res;
      try {
        res = await this.fetch(url, { method, headers: h, body: payload });
      } catch (e) {
        if (attempt < 4) {
          hadTransientFailure = true;
          this.log.warn?.(`[${this.name}] network error on ${method} ${path} (${e.message}); retrying`);
          await this.sleep(2000 * attempt * attempt);
          continue;
        }
        throw new VofError(`Can't reach VOF (${method} ${path}): ${e.message}`);
      }

      // Stoat tells us when a rate-limit bucket is empty; wait before the next call.
      const remaining = res.headers?.get?.('x-ratelimit-remaining');
      const resetAfter = Number(res.headers?.get?.('x-ratelimit-reset-after'));
      if (remaining === '0' && resetAfter > 0) this.pauseUntil = Date.now() + resetAfter;

      const text = await res.text();
      let json = null;
      try { json = text ? JSON.parse(text) : null; } catch { /* not JSON */ }

      if (res.ok) return json;

      if (res.status === 429) {
        const ms = Number(json?.retry_after ?? resetAfter) || 5000;
        if (ms > this.maxRateWaitMs || attempt >= 8) {
          throw new VofError(`VOF rate limit on ${method} ${path}: retry after ${Math.ceil(ms / 1000)}s`, { status: 429, body: json });
        }
        await this.sleep(ms + 250);
        // A 429 was never posted, so the retry gets a fresh key (Stoat may have used up the old one).
        if (headers['Idempotency-Key']) headers = { ...headers, 'Idempotency-Key': randomUUID() };
        continue;
      }
      if ((res.status >= 500 || res.status === 408) && attempt < 4) {
        hadTransientFailure = true;
        this.log.warn?.(`[${this.name}] VOF ${res.status} on ${method} ${path}; retrying`);
        await this.sleep(2000 * attempt * attempt);
        continue;
      }
      // A retried send whose first try actually went through (the reply was lost):
      // Stoat refuses the reused Idempotency-Key. The message is already posted.
      if (hadTransientFailure && headers['Idempotency-Key'] && (res.status === 409 || json?.type === 'DuplicateNonce')) {
        return { _id: null, duplicate: true };
      }
      throw this.#error(method, path, res.status, json, text);
    }
  }

  #error(method, path, status, json, text) {
    const type = json?.type ?? null;
    let hint = null;
    if (type === 'MissingPermission' || status === 403) {
      const perm = json?.permission ? ` (${json.permission})` : '';
      hint = `The bot is missing a permission${perm}. Give the "Bots" role Send Messages` +
        ` (plus Send Embeds, Upload Files or Masquerade if this post uses them) on that channel.`;
    } else if (type === 'NotFound' || status === 404) {
      hint = 'Check the channel/message id, and that the bot has been added to the server.';
    } else if (status === 401 || type === 'InvalidSession') {
      hint = 'The bot token was refused. Copy it again from VOF: Settings > My Bots.';
    } else if (type === 'PayloadTooLarge') {
      hint = `The message is over VOF's ${this.maxBytes}-byte limit (emoji and curly quotes count as 3-4 bytes).`;
    }
    return new VofError(`VOF ${status}${type ? ' ' + type : ''} on ${method} ${path}: ${text.slice(0, 300)}`,
      { status, type, body: json, hint });
  }

  // ------------------------------------------------------------- channels

  /** Channels of the server the bot can see: [{id, name}]. */
  async listChannels(serverId = this.serverId) {
    if (!serverId) throw new VofError('No server id. Set VOF_SERVER_ID to find channels by name.');
    const server = await this.request('GET', `/servers/${serverId}`);
    const out = [];
    for (const id of server?.channels ?? []) {
      try {
        const ch = await this.request('GET', `/channels/${id}`);
        out.push({ id, name: ch?.name ?? id });
      } catch (e) {
        if (e.status !== 403 && e.status !== 404) throw e; // channel the bot can't see
      }
    }
    return out;
  }

  /** A channel id from an id or a name ("Daily Links", "daily-links", "📰 Daily Links"). */
  async channelId(nameOrId) {
    const key = String(nameOrId ?? '').trim();
    if (!key) throw new VofError('No channel given.');
    if (ULID.test(key)) return key;
    const want = normName(key);
    if (this.channelCache.has(want)) return this.channelCache.get(want).id;
    const chans = await this.listChannels();
    const match = chans.find(c => normName(c.name) === want)
      ?? chans.find(c => normName(c.name).endsWith(want))
      ?? chans.find(c => normName(c.name).includes(want));
    if (!match) {
      throw new VofError(`No channel named like "${key}" that the bot can see.`,
        { hint: `Channels it can see: ${chans.map(c => c.name).join(', ') || '(none; is the bot in the server?)'}` });
    }
    this.channelCache.set(want, match);
    return match.id;
  }

  // --------------------------------------------------------------- posting

  /**
   * Post to a channel. Long text is split into several messages.
   *
   * @param {string} channel  channel id or name
   * @param {string|object} msg  text, or {
   *     content, embeds: [{title, description, url, iconUrl, colour, media|image}],
   *     files: [path | {data, name}]   (uploaded and attached to the first message),
   *     attachments: [file ids already uploaded],
   *     as: {name, avatar, colour}      (masquerade: post under another name/avatar),
   *     replyTo: messageId, silent: bool, mentionEveryone: bool,
   *     reactions: ['👍'], restrictReactions: bool }
   * Each message gets its own Idempotency-Key, so a retry after a lost reply never
   * double-posts. To avoid re-posting the same item on the next run, use SeenStore.
   * @returns {Promise<object[]>} the sent messages, in order
   */
  async send(channel, msg) {
    const m = typeof msg === 'string' ? { content: msg } : { ...msg };
    const channelId = await this.channelId(channel);

    const attachments = [...(m.attachments ?? [])];
    for (const f of m.files ?? []) attachments.push(await this.upload(f));
    if (attachments.length > LIMITS.attachments) throw new VofError(`At most ${LIMITS.attachments} files per message.`);

    const embeds = [];
    for (const e of m.embeds ?? []) embeds.push(await this.#embed(e));
    if (embeds.length > LIMITS.embeds) throw new VofError(`At most ${LIMITS.embeds} embeds per message.`);
    const embedBytes = embeds.reduce((n, e) => n + byteLength(e.description ?? ''), 0);
    if (embedBytes > this.maxBytes) throw new VofError(`Embed text is ${embedBytes} bytes; the limit is ${this.maxBytes}.`);

    let parts = splitText(m.content ?? '', this.maxBytes - embedBytes);
    if (!parts.length) parts = [''];
    if (!parts[0] && !embeds.length && !attachments.length) throw new VofError('Nothing to post.');

    let flags = 0;
    if (m.silent) flags |= FLAG_SILENT;
    if (m.mentionEveryone) {
      if (m.silent) throw new VofError("A post can't be both silent and mention everyone.");
      flags |= FLAG_MENTION_EVERYONE;
    }

    const sent = [];
    for (let i = 0; i < parts.length; i++) {
      const first = i === 0;
      const body = {};
      if (parts[i]) body.content = parts[i];
      if (first && embeds.length) body.embeds = embeds;
      if (first && attachments.length) body.attachments = attachments;
      if (first && m.replyTo) body.replies = [{ id: m.replyTo, mention: false, fail_if_not_exists: false }];
      if (m.as) body.masquerade = masquerade(m.as);
      const f = first ? flags : flags & FLAG_SILENT; // mention everyone only once
      if (f) body.flags = f;
      if (first && m.reactions?.length) {
        body.interactions = { reactions: m.reactions, restrict_reactions: !!m.restrictReactions };
      }
      sent.push(await this.request('POST', `/channels/${channelId}/messages`, body, { 'Idempotency-Key': randomUUID() }));
    }
    return sent;
  }

  /**
   * Post several messages that belong together (e.g. the blocks from packBlocks),
   * one after another, in order.
   */
  async sendAll(channel, messages) {
    const out = [];
    for (const m of messages) out.push(...await this.send(channel, m));
    return out;
  }

  /** Change a message the bot posted. */
  async edit(channel, messageId, { content, embeds } = {}) {
    const channelId = await this.channelId(channel);
    const body = {};
    if (content !== undefined) {
      if (byteLength(content) > this.maxBytes) throw new VofError(`Edited text is over ${this.maxBytes} bytes.`);
      body.content = content;
    }
    if (embeds) body.embeds = await Promise.all(embeds.map(e => this.#embed(e)));
    return this.request('PATCH', `/channels/${channelId}/messages/${messageId}`, body);
  }

  async remove(channel, messageId) {
    const channelId = await this.channelId(channel);
    return this.request('DELETE', `/channels/${channelId}/messages/${messageId}`);
  }

  async pin(channel, messageId) {
    const channelId = await this.channelId(channel);
    return this.request('POST', `/channels/${channelId}/messages/${messageId}/pin`);
  }

  async unpin(channel, messageId) {
    const channelId = await this.channelId(channel);
    return this.request('DELETE', `/channels/${channelId}/messages/${messageId}/pin`);
  }

  /** Recent messages in a channel (newest first), for bots that check what's already posted. */
  async recent(channel, limit = 50) {
    const channelId = await this.channelId(channel);
    const r = await this.request('GET', `/channels/${channelId}/messages?limit=${Math.min(100, limit)}&sort=Latest`);
    return Array.isArray(r) ? r : r?.messages ?? [];
  }

  /** The bot's own user. */
  me() {
    return this.request('GET', '/users/@me');
  }

  /**
   * Upload a file to VOF's file server. Returns its id for `attachments` or an embed's media.
   * @param {string|{data: Buffer|Uint8Array, name: string, type?: string}} file
   * @param {string} [tag] attachments | avatars | banners | icons | emojis
   */
  async upload(file, tag = 'attachments') {
    let data, name, type;
    if (typeof file === 'string') { data = await readFile(file); name = basename(file); }
    else ({ data, name, type } = file);
    type ??= mimeFor(name);
    const run = async () => {
      const form = new FormData();
      form.append('file', new Blob([data], { type }), name);
      return this.#request('POST', `/${tag}`, form, {}, `${this.autumnUrl}/${tag}`);
    };
    const p = this.queue.then(run, run);
    this.queue = p.catch(() => {});
    const r = await p;
    if (!r?.id) throw new VofError(`Upload of ${name} returned no id.`);
    return r.id;
  }

  /**
   * Post a short alert for staff (e.g. into a bot-alerts channel). Never throws:
   * an alert failing must not take the bot down with it.
   */
  async alert(channel, title, details = '') {
    try {
      const block = details ? '\n```\n' + String(details).replace(/```/g, "'''").slice(0, 1500) + '\n```' : '';
      await this.send(channel, `⚠️ **${this.name}: ${title}**${block}`);
      return true;
    } catch (e) {
      this.log.error?.(`[${this.name}] alert failed: ${e.message}`);
      return false;
    }
  }

  async #embed(e) {
    const out = {};
    if (e.title) out.title = clipChars(e.title, LIMITS.embedTitle);
    if (e.description) out.description = String(e.description);
    if (e.url) out.url = clipChars(e.url, LIMITS.embedUrl, '');
    if (e.iconUrl ?? e.icon_url) out.icon_url = clipChars(e.iconUrl ?? e.icon_url, LIMITS.embedUrl, '');
    if (e.colour ?? e.color) {
      const c = String(e.colour ?? e.color);
      if (!COLOUR.test(c)) throw new VofError(`Embed colour "${c}" isn't a CSS colour like #1E3A8A.`);
      out.colour = c;
    }
    if (e.media) out.media = e.media;
    else if (e.image) out.media = await this.upload(e.image);
    if (!Object.keys(out).length) throw new VofError('Empty embed.');
    return out;
  }
}

/** Masquerade object within Stoat's limits. Needs the Masquerade permission;
 *  a colour also needs Manage Roles. */
function masquerade(as) {
  const out = {};
  if (as.name) out.name = clipChars(as.name, LIMITS.masqueradeName);
  if (as.avatar) out.avatar = String(as.avatar).slice(0, LIMITS.masqueradeAvatar);
  if (as.colour ?? as.color) out.colour = String(as.colour ?? as.color);
  return out;
}

export function normName(s) {
  return String(s ?? '').toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]/gu, '');
}

function mimeFor(name = '') {
  const ext = name.toLowerCase().split('.').pop();
  return {
    png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp',
    mp4: 'video/mp4', webm: 'video/webm', mp3: 'audio/mpeg', pdf: 'application/pdf', txt: 'text/plain',
  }[ext] ?? 'application/octet-stream';
}
