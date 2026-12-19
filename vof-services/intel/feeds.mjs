// Fetching headlines: RSS/Atom feeds, NewsAPI, GNews and the CBI news page.
// Ported from sources.py (feedparser/BeautifulSoup) to plain Node with no dependencies.

import {
  GNEWS_QUERIES, NEWSAPI_QUERIES, RSS_FEEDS, SCRAPE_TARGETS, USER_AGENT,
} from './config.mjs';

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—',
  lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', hellip: '…', bull: '•', middot: '·', copy: '©', reg: '®', trade: '™' };

export function decodeEntities(s) {
  return String(s ?? '').replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] === '#') {
      const cp = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(cp) && cp > 0 && cp < 0x110000 ? String.fromCodePoint(cp) : m;
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}

/** Text of an XML/HTML fragment: CDATA unwrapped, tags removed, entities decoded, spaces collapsed. */
export function plainText(s) {
  let t = String(s ?? '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1');
  // Feeds often double-encode HTML inside <description>: decode once, then strip tags.
  if (/&lt;\/?[a-z]/i.test(t)) t = decodeEntities(t);
  t = t.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ');
  return decodeEntities(t).replace(/\s+/g, ' ').trim();
}

function tag(block, names) {
  for (const n of names) {
    const m = block.match(new RegExp(`<${n}(?:\\s[^>]*)?>([\\s\\S]*?)</${n}>`, 'i'));
    if (m) return m[1];
  }
  return '';
}

function atomLink(block) {
  const links = [...block.matchAll(/<link\b([^>]*?)\/?>/gi)].map(m => m[1]);
  const attr = (a, n) => (a.match(new RegExp(`\\b${n}\\s*=\\s*["']([^"']*)["']`, 'i')) || [])[1];
  const alt = links.find(a => attr(a, 'href') && (!attr(a, 'rel') || attr(a, 'rel') === 'alternate'));
  return alt ? decodeEntities(attr(alt, 'href')) : '';
}

function parseDate(s) {
  const t = Date.parse(plainText(s));
  return Number.isFinite(t) ? t / 1000 : 0;
}

/** Parse an RSS 2.0 / RSS 1.0 / Atom document into [{title, url, description, published_at}]. */
export function parseFeed(xml, limit = 20) {
  const out = [];
  const blocks = [...String(xml).matchAll(/<(item|entry)\b[^>]*>([\s\S]*?)<\/\1>/gi)].map(m => m[2]);
  for (const b of blocks.slice(0, limit)) {
    const title = plainText(tag(b, ['title']));
    let url = plainText(tag(b, ['link']));
    if (!/^https?:\/\//i.test(url)) url = atomLink(b) || plainText(tag(b, ['guid', 'id']));
    if (!title || !/^https?:\/\//i.test(url)) continue;
    out.push({
      title,
      url: url.trim(),
      description: plainText(tag(b, ['description', 'summary', 'content:encoded', 'content'])).slice(0, 500),
      published_at: parseDate(tag(b, ['pubDate', 'published', 'updated', 'dc:date'])),
    });
  }
  return out;
}

export function normalize(a, sourceName) {
  return {
    title: String(a.title ?? '').trim(),
    url: String(a.url ?? '').trim(),
    description: String(a.description ?? '').trim().slice(0, 500),
    source_name: sourceName,
    published_at: a.published_at || Date.now() / 1000,
  };
}

export class Fetcher {
  constructor({ fetch = globalThis.fetch, log = console } = {}) {
    this.fetch = fetch;
    this.log = log;
  }

  async text(url, { timeoutMs = 20000, headers = {} } = {}) {
    const res = await this.fetch(url, {
      headers: { 'User-Agent': USER_AGENT, 'Accept-Language': 'en-US,en;q=0.9', ...headers },
      signal: AbortSignal.timeout(timeoutMs),
      redirect: 'follow',
    });
    if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status}`), { status: res.status });
    return res.text();
  }

  async json(url, opts) {
    return JSON.parse(await this.text(url, opts));
  }

  async rss(feed) {
    try {
      const items = parseFeed(await this.text(feed.url));
      return items.map(a => normalize(a, feed.name));
    } catch (e) {
      this.log.warn(`RSS ${feed.name}: ${e.message}`);
      return [];
    }
  }

  async allRss(feeds = RSS_FEEDS) {
    const lists = await Promise.all(feeds.map(f => this.rss(f)));
    return lists.flat();
  }

  async newsapi(key) {
    if (!key) return [];
    const since = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
    const out = [];
    for (const q of NEWSAPI_QUERIES) {
      try {
        const u = new URL('https://newsapi.org/v2/everything');
        Object.entries({ q, apiKey: key, language: 'en', sortBy: 'publishedAt', pageSize: 15, from: since })
          .forEach(([k, v]) => u.searchParams.set(k, v));
        const data = await this.json(u.href, { timeoutMs: 15000 });
        for (const it of data.articles ?? []) {
          if (!it.title || !it.url || it.title === '[Removed]') continue;
          const pub = Date.parse(it.publishedAt ?? '');
          out.push(normalize({ title: it.title, url: it.url, description: it.description ?? '',
            published_at: Number.isFinite(pub) ? pub / 1000 : 0 }, it.source?.name || 'NewsAPI'));
        }
      } catch (e) { this.log.warn(`NewsAPI "${q}": ${e.message}`); }
    }
    return out;
  }

  async gnews(key) {
    if (!key) return [];
    const out = [];
    for (const q of GNEWS_QUERIES) {
      try {
        const u = new URL('https://gnews.io/api/v4/search');
        Object.entries({ q, token: key, lang: 'en', max: 10, sortby: 'publishedAt' })
          .forEach(([k, v]) => u.searchParams.set(k, v));
        const data = await this.json(u.href, { timeoutMs: 15000 });
        for (const it of data.articles ?? []) {
          if (!it.title || !it.url) continue;
          out.push(normalize({ title: it.title, url: it.url, description: it.description ?? '' }, it.source?.name || 'GNews'));
        }
      } catch (e) { this.log.warn(`GNews "${q}": ${e.message}`); }
    }
    return out;
  }

  /** Links on a news page (replaces the BeautifulSoup CSS selector). */
  async scrape(target) {
    try {
      const html = await this.text(target.url);
      const out = [];
      for (const m of html.matchAll(/<a\b[^>]*\bhref\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
        let href = decodeEntities(m[1]);
        const title = plainText(m[2]);
        if (!title || title.length < 10 || !href) continue;
        if (target.hrefMatch && !target.hrefMatch.test(href)) continue;
        if (href.startsWith('/')) href = (target.baseUrl ?? '') + href;
        if (!/^https?:\/\//.test(href) || out.some(a => a.url === href)) continue;
        out.push(normalize({ title, url: href }, target.name));
        if (out.length >= 15) break;
      }
      return out;
    } catch (e) {
      this.log.warn(`Scrape ${target.name}: ${e.message}`);
      return [];
    }
  }

  /** Everything for the Intel Feed, fetched at the same time. */
  async allSources({ newsapiKey, gnewsKey } = {}) {
    const lists = await Promise.all([
      this.allRss(),
      this.newsapi(newsapiKey),
      this.gnews(gnewsKey),
      ...SCRAPE_TARGETS.map(t => this.scrape(t)),
    ]);
    return lists.flat();
  }
}
