#!/usr/bin/env node
// MarkZ Intel for VOF: the Intel Feed, Dinar Guru Roundup, Precious Metals and
// live stream alerts from the Telegram @MarkzIntelBot, posting to chat.joinvof.com.
//
//   node intel/main.mjs                      run the service (what Docker does)
//   node intel/main.mjs --once news          one Intel Feed run, then exit
//   node intel/main.mjs --once guru|metals|streams
//   node intel/main.mjs --once news --dry-run   print what would be posted; post and save nothing
//   node intel/main.mjs --check              show which VOF channel each feed posts to
//   node intel/main.mjs --streamtest         what YouTube/Rumble look like right now

import { realpathSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { VofClient } from '../poster/vof.mjs';
import { Commands } from './commands.mjs';
import { GURU_EXCLUDE_NAMES, GURU_RSS_FEEDS, loadSettings } from './config.mjs';
import { Fetcher } from './feeds.mjs';
import { formatArticle, formatHeadlines, formatMetals, promoLine } from './format.mjs';
import { IntelState, processArticles } from './process.mjs';
import { StreamChecker } from './streams.mjs';

const ET_CLOCK = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

export class IntelBot {
  constructor({ settings, vof, fetcher, state, log = console, now = () => Date.now() }) {
    Object.assign(this, { settings, vof, fetcher, state, log, now });
    this.running = new Set();
    this.lastAlert = new Map();
    this.streams = new StreamChecker({
      settings: settings.streams, fetcher, state, log, now,
      post: (ch, content, opts) => this.post(ch, content, opts),
      edit: (ch, id, content) => this.edit(ch, id, content),
    });
    this.metalsCache = null;
  }

  channel(key) {
    return this.settings.channels[key] || key;
  }

  /** Post to a channel by its key ("intel", "guru", ...). Returns the first message id. */
  async post(key, content, opts = {}) {
    if (this.settings.dryRun) {
      this.log.info(`\n--- would post in ${this.channel(key)} ---\n${content}`);
      return null;
    }
    const sent = await this.vof.send(this.channel(key), { content, ...opts });
    return sent[0]?._id ?? null;
  }

  async edit(key, id, content) {
    if (this.settings.dryRun || !id) {
      this.log.info(`\n--- would edit ${id} in ${this.channel(key)} ---\n${content}`);
      return;
    }
    await this.vof.edit(this.channel(key), id, { content });
  }

  promo(every) {
    const n = this.state.bump('posts');
    if (!this.settings.promos.enabled || !every || n % every) return '';
    return promoLine(this.state.bump(`promo_slot`));
  }

  // ── Intel Feed ────────────────────────────────────────────────────────────
  async runNews() {
    const c = this.settings.news;
    const firstRun = !Object.keys(this.state.data.seen).length;
    const raw = await this.fetcher.allSources({ newsapiKey: c.newsapiKey, gnewsKey: c.gnewsKey });
    const { fresh, breaking } = processArticles(raw, this.state, 'news');
    let posted = 0;
    const done = new Set();
    // Breaking news goes out right away, on top of the regular batch.
    // (Not on the very first run, when every story looks new.)
    if (c.breaking && !firstRun) {
      for (const a of breaking) { await this.postArticle('intel', 'news', a); done.add(a.url); posted++; }
    }
    const batch = this.state.nextPending('news', c.maxPerRun + done.size, { maxAgeHours: c.maxPendingHours })
      .filter(a => !done.has(a.url)).slice(0, c.maxPerRun);
    for (const a of batch) { await this.postArticle('intel', 'news', a); posted++; }
    this.state.save();
    this.log.info(`Intel Feed: ${raw.length} fetched, ${fresh.length} new (${breaking.length} breaking), ${posted} posted`);
    return posted;
  }

  async postArticle(key, feed, a) {
    const promo = this.promo(feed === 'guru' ? this.settings.promos.guruEvery : this.settings.promos.newsEvery);
    await this.post(key, formatArticle(a, { promo, disclaimer: feed === 'guru' }));
    this.state.markPosted(feed, a);
    if (!this.settings.dryRun) this.state.save(); // after each post, so a crash never reposts
  }

  // ── Dinar Guru Roundup ────────────────────────────────────────────────────
  async runGuru() {
    const c = this.settings.guru;
    const raw = (await this.fetcher.allRss(GURU_RSS_FEEDS))
      .filter(a => !GURU_EXCLUDE_NAMES.some(n => `${a.title}${a.description}`.toLowerCase().includes(n)));
    const { fresh } = processArticles(raw, this.state, 'guru');
    const batch = this.state.nextPending('guru', c.maxPerRun, { maxAgeHours: 24 * 7 });
    for (const a of batch) await this.postArticle('guru', 'guru', a);
    this.state.save();
    this.log.info(`Dinar Guru Roundup: ${raw.length} fetched, ${fresh.length} new, ${batch.length} posted`);
    return batch.length;
  }

  // ── Precious Metals ───────────────────────────────────────────────────────
  async metalPrices() {
    const c = this.settings.metals;
    if (!c.apiKey) throw new Error('METALS_API_KEY is not set');
    if (this.metalsCache && this.now() - this.metalsCache.at < c.cacheMinutes * 60000) return this.metalsCache.data;
    const u = new URL('https://api.metals.dev/v1/latest');
    Object.entries({ api_key: c.apiKey, currency: 'USD', unit: 'toz' }).forEach(([k, v]) => u.searchParams.set(k, v));
    const data = await this.fetcher.json(u.href, { timeoutMs: 10000 });
    if (data?.status && data.status !== 'success') throw new Error(`metals.dev: ${data.error_message ?? data.status}`);
    this.metalsCache = { at: this.now(), data };
    return data;
  }

  async runMetals() {
    const data = await this.metalPrices();
    await this.post('metals', formatMetals(data, new Date(this.now())));
    this.log.info('Precious Metals posted');
  }

  /** True once a day, at or after METALS_POST_TIME (Eastern), within 3 hours of it. */
  metalsDue() {
    const p = Object.fromEntries(ET_CLOCK.formatToParts(new Date(this.now())).map(x => [x.type, x.value]));
    const today = `${p.year}-${p.month}-${p.day}`;
    const [h, m] = this.settings.metals.postAt.split(':').map(Number);
    const mins = Number(p.hour) * 60 + Number(p.minute) - (h * 60 + m);
    if (mins < 0 || mins > 180 || this.state.get('metals_last') === today) return false;
    return today;
  }

  // ── Live streams ──────────────────────────────────────────────────────────
  async runStreams() {
    const did = await this.streams.check();
    if (!this.settings.dryRun) this.state.save();
    return did;
  }

  // ── Service ───────────────────────────────────────────────────────────────

  /** Run a job unless it's still running from last time; tell staff if it fails. */
  async job(name, fn) {
    if (this.running.has(name)) return;
    this.running.add(name);
    try {
      return await fn();
    } catch (e) {
      this.log.error(`${name} failed: ${e.stack ?? e.message}`);
      const last = this.lastAlert.get(name) ?? 0;
      if (this.settings.channels.alerts && this.now() - last > 6 * 3600000) {
        this.lastAlert.set(name, this.now());
        await this.vof.alert(this.settings.channels.alerts, `${name} failed`, e.message);
      }
    } finally {
      this.running.delete(name);
    }
  }

  start() {
    const s = this.settings;
    const every = (ms, firstMs, name, fn) => {
      setTimeout(() => { this.job(name, fn); setInterval(() => this.job(name, fn), ms); }, firstMs);
    };
    if (s.news.enabled) every(s.news.intervalMinutes * 60000, 60000, 'Intel Feed', () => this.runNews());
    if (s.guru.enabled) every(s.guru.intervalMinutes * 60000, 120000, 'Dinar Guru Roundup', () => this.runGuru());
    if (s.streams.enabled) every(s.streams.intervalSeconds * 1000, 30000, 'Stream alerts', () => this.runStreams());
    if (s.metals.enabled && s.metals.apiKey) {
      every(60000, 5000, 'Precious Metals', async () => {
        const day = this.metalsDue();
        if (!day) return;
        await this.runMetals();
        this.state.set('metals_last', day);
        this.state.save();
      });
    }
    this.log.info(`MarkZ Intel started: news every ${s.news.intervalMinutes} min, guru every ${s.guru.intervalMinutes} min, ` +
      `streams every ${s.streams.intervalSeconds}s, metals ${s.metals.apiKey ? `daily at ${s.metals.postAt} ET` : 'off (no METALS_API_KEY)'}.`);
  }

  async startCommands() {
    const s = this.settings;
    if (!s.commands.enabled) return null;
    const me = await this.vof.me();
    const cmds = new Commands({
      wsUrl: s.commands.wsUrl, token: this.vof.token, botId: me._id, log: this.log,
      handlers: {
        '/metals': async () => (s.metals.apiKey ? formatMetals(await this.metalPrices(), new Date(this.now())) : null),
        '/news': async () => formatHeadlines(this.state.data.recent),
      },
    });
    cmds.start((channel, replyTo, content) => this.vof.send(channel, { content, replyTo }));
    return cmds;
  }
}

async function main(argv) {
  const settings = loadSettings();
  const has = f => argv.includes(f);
  const arg = f => argv[argv.indexOf(f) + 1];
  settings.dryRun = has('--dry-run');
  const log = { info: (...a) => console.log(new Date().toISOString(), ...a), warn: (...a) => console.warn(new Date().toISOString(), 'WARN', ...a), error: (...a) => console.error(new Date().toISOString(), 'ERROR', ...a) };
  const state = new IntelState(join(settings.dataDir, 'intel-state.json'));
  if (settings.dryRun) state.file = null; // look, don't touch
  const vof = new VofClient({ name: 'MarkZ Intel', log });
  const bot = new IntelBot({ settings, vof, fetcher: new Fetcher({ log }), state, log });

  if (has('--check')) {
    const me = await vof.me();
    console.log(`Bot: ${me.display_name ?? me.username} (${me.username}#${me.discriminator})`);
    for (const [key, name] of Object.entries(settings.channels)) {
      if (!name) continue;
      try { console.log(`  ${key.padEnd(14)} -> ${name}: ${await vof.channelId(name)}`); } catch (e) { console.log(`  ${key.padEnd(14)} -> ${name}: NOT FOUND (${e.message.split('\n')[0]})`); }
    }
    return;
  }
  if (has('--streamtest')) { console.log(await bot.streams.report()); return; }
  if (has('--once')) {
    const what = arg('--once');
    const run = { news: () => bot.runNews(), guru: () => bot.runGuru(), metals: () => bot.runMetals(), streams: () => bot.runStreams() }[what];
    if (!run) throw new Error('Use --once news, guru, metals or streams');
    await run();
    return;
  }
  bot.start();
  await bot.startCommands().catch(e => log.warn(`Chat commands are off: ${e.message}`));
}

const isMain = (() => { try { return realpathSync(process.argv[1]) === fileURLToPath(import.meta.url); } catch { return false; } })();
if (isMain) {
  main(process.argv.slice(2)).catch(e => { console.error(e.message); process.exit(1); });
}
