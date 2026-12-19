// Article pipeline, ported from processor.py + database.py:
// relevance filter -> URL/fingerprint dedup -> fuzzy title dedup -> categorize -> queue.
// The SQLite database became one small JSON state file.

import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { BREAKING_TRIGGERS, CATEGORIES, CATEGORY_ORDER, RELEVANCE_KEYWORDS } from './config.mjs';

const lowerText = a => `${a.title ?? ''} ${a.description ?? ''}`.toLowerCase();

export const isRelevant = a => RELEVANCE_KEYWORDS.some(k => lowerText(a).includes(k));
export const isBreaking = a => BREAKING_TRIGGERS.some(t => String(a.title ?? '').toLowerCase().includes(t));

export function categorize(a) {
  const text = lowerText(a);
  return CATEGORY_ORDER.find(c => CATEGORIES[c].keywords.some(k => text.includes(k))) ?? 'general';
}

const squash = t => String(t ?? '').toLowerCase().split(/\s+/).filter(Boolean).join(' ');

export function fingerprint(title) {
  return createHash('md5').update(squash(title)).digest('hex');
}

/** Same number as Python's difflib.SequenceMatcher(None, a, b).ratio() for short strings. */
export function similarity(a, b) {
  if (!a.length && !b.length) return 1;
  const matches = (aLo, aHi, bLo, bHi) => {
    // Longest common block in a[aLo:aHi], b[bLo:bHi] (earliest in a, then in b, like difflib).
    let best = 0, bi = aLo, bj = bLo;
    let prev = new Map();
    for (let i = aLo; i < aHi; i++) {
      const cur = new Map();
      for (let j = bLo; j < bHi; j++) {
        if (a[i] !== b[j]) continue;
        const k = (prev.get(j - 1) ?? 0) + 1;
        cur.set(j, k);
        if (k > best) { best = k; bi = i - k + 1; bj = j - k + 1; }
      }
      prev = cur;
    }
    if (!best) return 0;
    return best + matches(aLo, bi, bLo, bj) + matches(bi + best, aHi, bj + best, bHi);
  };
  return (2 * matches(0, a.length, 0, b.length)) / (a.length + b.length);
}

/**
 * Everything the bot remembers between runs, in one JSON file:
 *  - seen: url -> fingerprint, and fingerprints, for 7 days (the old "articles" table)
 *  - pending: relevant articles not posted yet, per feed ("news" / "guru")
 *  - titles: last 500 titles for fuzzy matching
 *  - recent: last posted headlines, for /news
 *  - counters and small values (promo rotation, metals day, stream state)
 */
export class IntelState {
  constructor(file, { now = () => Date.now() } = {}) {
    this.file = file;
    this.now = now;
    this.data = { seen: {}, fps: {}, pending: { news: [], guru: [] }, titles: [], recent: [], counters: {}, kv: {} };
    if (file) {
      try {
        Object.assign(this.data, JSON.parse(readFileSync(file, 'utf8')));
      } catch (e) {
        if (e.code !== 'ENOENT') throw new Error(`Can't read ${file}: ${e.message}`);
      }
    }
  }

  exists(url, fp) {
    return Object.hasOwn(this.data.seen, url) || Object.hasOwn(this.data.fps, fp);
  }

  isFuzzyDuplicate(title) {
    const t = squash(title);
    return this.data.titles.some(s => similarity(t, s) >= 0.8);
  }

  remember(article) {
    const t = this.now() / 1000;
    this.data.seen[article.url] = t;
    this.data.fps[fingerprint(article.title)] = t;
    this.data.titles.push(squash(article.title));
    if (this.data.titles.length > 500) this.data.titles = this.data.titles.slice(-500);
  }

  queue(feed, article) {
    this.data.pending[feed] ??= [];
    this.data.pending[feed].push(article);
  }

  /** Newest unposted articles of a feed (old bot: ORDER BY published_at DESC LIMIT n). */
  nextPending(feed, n, { maxAgeHours = 48 } = {}) {
    const cutoff = this.now() / 1000 - maxAgeHours * 3600;
    const list = (this.data.pending[feed] ?? []).filter(a => (a.fetched_at ?? a.published_at) >= cutoff);
    this.data.pending[feed] = list;
    return [...list].sort((x, y) => y.published_at - x.published_at).slice(0, n);
  }

  markPosted(feed, article) {
    this.data.pending[feed] = (this.data.pending[feed] ?? []).filter(a => a.url !== article.url);
    this.data.recent.unshift({ title: article.title, url: article.url, source_name: article.source_name,
      category: article.category, feed, posted_at: this.now() / 1000 });
    this.data.recent = this.data.recent.slice(0, 50);
  }

  bump(name) {
    this.data.counters[name] = (this.data.counters[name] ?? 0) + 1;
    return this.data.counters[name];
  }

  get(key, d = null) { return this.data.kv[key] ?? d; }
  set(key, v) { this.data.kv[key] = v; }

  /** Drop what's older than 7 days (old daily_cleanup) and write the file atomically. */
  save() {
    const cutoff = this.now() / 1000 - 7 * 86400;
    for (const map of [this.data.seen, this.data.fps]) {
      for (const [k, t] of Object.entries(map)) if (t < cutoff) delete map[k];
    }
    if (!this.file) return;
    mkdirSync(dirname(this.file), { recursive: true });
    const tmp = `${this.file}.tmp-${process.pid}`;
    writeFileSync(tmp, JSON.stringify(this.data));
    renameSync(tmp, this.file);
  }
}

/**
 * Run raw articles through the pipeline and queue the new ones.
 * Returns {fresh, breaking}.
 */
export function processArticles(raw, state, feed = 'news') {
  const fresh = [], breaking = [];
  for (const a of raw) {
    if (!isRelevant(a)) continue;
    if (state.exists(a.url, fingerprint(a.title))) continue;
    if (state.isFuzzyDuplicate(a.title)) continue;
    const article = { ...a, category: categorize(a), feed, fetched_at: state.now() / 1000 };
    state.remember(article);
    state.queue(feed, article);
    fresh.push(article);
    if (isBreaking(article)) breaking.push(article);
  }
  return { fresh, breaking };
}
