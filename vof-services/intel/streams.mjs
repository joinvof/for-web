// Live stream alerts, ported from stream_checker.py.
// Watches YouTube (page scrape, or the Data API) and Rumble, posts "MarkZ is LIVE"
// into the show's channel, and edits that post when the second platform goes live.

import { SHOWS } from './config.mjs';
import { decodeEntities } from './feeds.mjs';
import { formatLive } from './format.mjs';

export const GRACE_PERIOD = 300; // s: a stream that drops for < 5 min is the same stream
export const EDIT_WINDOW = 300; // s: second platform within 5 min edits the first post

// ── YouTube ────────────────────────────────────────────────────────────────

function ytTitle(o) {
  const t = o.title ?? {};
  if (Array.isArray(t.runs)) return t.runs.map(r => r.text ?? '').join('');
  return t.simpleText ?? '';
}

/** Walk ytInitialData for a video marked LIVE. */
export function ytWalkLive(obj) {
  if (Array.isArray(obj)) {
    for (const x of obj) { const r = ytWalkLive(x); if (r) return r; }
    return null;
  }
  if (!obj || typeof obj !== 'object') return null;
  if (obj.videoId) {
    const live = (obj.thumbnailOverlays ?? []).some(ov => ov?.thumbnailOverlayTimeStatusRenderer?.style === 'LIVE');
    if (live || obj.isLive || obj.isLiveNow) return { video_id: obj.videoId, title: ytTitle(obj) };
  }
  for (const v of Object.values(obj)) { const r = ytWalkLive(v); if (r) return r; }
  return null;
}

export function ytParsePage(html) {
  const m = html.match(/var\s+ytInitialData\s*=\s*(\{[\s\S]+?\})\s*;\s*<\/script>/)
    ?? html.match(/window\["ytInitialData"\]\s*=\s*(\{[\s\S]+?\})\s*;/);
  if (!m) return null;
  let data;
  try { data = JSON.parse(m[1]); } catch { return null; }
  const v = ytWalkLive(data);
  return v ? { ...v, url: `https://www.youtube.com/watch?v=${v.video_id}` } : null;
}

// ── Rumble ─────────────────────────────────────────────────────────────────

export function rumbleParsePage(html) {
  const clean = s => decodeEntities(s).trim();
  // A: live item with its link and title
  let m = html.match(/class="[^"]*video-item--live[^"]*"[\s\S]*?<a\s+[^>]*href="(\/[^"]+\.html)"[^>]*>[\s\S]*?class="[^"]*video-item--title[^"]*"[^>]*>([^<]+)/);
  if (m) return { title: clean(m[2]), url: `https://rumble.com${m[1]}` };
  // B: LIVE badge then a link
  m = html.match(/<span[^>]*class="[^"]*video-item--badge[^"]*"[^>]*>\s*LIVE\s*<\/span>[\s\S]*?<a\s+[^>]*href="(\/[^"]+\.html)"[^>]*>/i);
  if (m) {
    const esc = m[1].replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const t = html.match(new RegExp(`href="${esc}"[^>]*>\\s*([^<]+)`));
    return { title: t ? clean(t[1]) : 'MarkZ Live Stream', url: `https://rumble.com${m[1]}` };
  }
  // C: any LIVE text with a video link nearby
  const live = html.match(/>\s*LIVE\s*</i);
  if (live) {
    const region = html.slice(Math.max(0, live.index - 2000), live.index + live[0].length + 2000);
    const l = region.match(/<a\s+[^>]*href="(\/v[^"]+\.html)"[^>]*>/);
    if (l) {
      const t = region.match(/class="[^"]*title[^"]*"[^>]*>([^<]+)/);
      return { title: t ? clean(t[1]) : 'MarkZ Live Stream', url: `https://rumble.com${l[1]}` };
    }
  }
  // D: embedded JSON
  if (/"isLive"\s*:\s*true/.test(html)) {
    const l = html.match(/"embedUrl"\s*:\s*"(https:\/\/rumble\.com\/embed\/[^"]+)"/);
    const t = html.match(/"name"\s*:\s*"([^"]+)"/);
    if (l) return { title: t ? t[1] : 'MarkZ Live Stream', url: l[1] };
  }
  return null;
}

// ── Routing ────────────────────────────────────────────────────────────────

const ET_PARTS = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const DAYS = { Mon: 0, Tue: 1, Wed: 2, Thu: 3, Fri: 4, Sat: 5, Sun: 6 };

export function easternNow(date = new Date()) {
  const p = Object.fromEntries(ET_PARTS.formatToParts(date).map(x => [x.type, x.value]));
  return { weekday: DAYS[p.weekday], minutes: Number(p.hour) * 60 + Number(p.minute) };
}

/** Which channel a stream goes to: title keyword, then time slot, then Announcements. */
export function routeShow(title, date = new Date()) {
  const { weekday, minutes } = easternNow(date);
  const t = String(title ?? '').toLowerCase();
  for (const s of SHOWS) {
    if (s.keywordDays && !s.keywordDays.includes(weekday)) continue;
    if (s.keywords.some(k => t.includes(k))) return { channel: s.channel, emoji: s.emoji, name: s.name };
  }
  for (const s of SHOWS) {
    for (const w of s.windows) {
      if (w.days.includes(weekday) && minutes >= w.start[0] * 60 + w.start[1] && minutes <= w.end[0] * 60 + w.end[1]) {
        return { channel: s.channel, emoji: s.emoji, name: s.name };
      }
    }
  }
  return { channel: 'announcements', emoji: '🔴', name: 'Announcements' };
}

// ── Checker ────────────────────────────────────────────────────────────────

const FRESH = () => ({
  yt_video_id: null, yt_title: null, yt_url: null, rumble_url: null, rumble_title: null,
  last_yt_seen: 0, last_rumble_seen: 0, msg_id: null, msg_channel: null, msg_title: '', msg_emoji: '',
  notified_platforms: [], notification_time: 0,
});

export class StreamChecker {
  /**
   * @param {object} o
   * @param {object} o.settings  settings.streams
   * @param {object} o.fetcher   Fetcher (text/json)
   * @param {object} o.state     IntelState (stream state is kept under kv.stream)
   * @param {(channelKey, content, opts) => Promise<string|null>} o.post  returns message id
   * @param {(channelKey, msgId, content) => Promise<void>} o.edit
   */
  constructor({ settings, fetcher, state, post, edit, log = console, now = () => Date.now() }) {
    Object.assign(this, { settings, fetcher, state, post, edit, log, now });
  }

  get s() {
    const cur = this.state.get('stream');
    if (cur) return cur;
    const fresh = FRESH();
    this.state.set('stream', fresh);
    return fresh;
  }

  async youtube() {
    const c = this.settings;
    if (c.ytApi && c.youtubeApiKey && c.ytChannelId) {
      try {
        const u = new URL('https://www.googleapis.com/youtube/v3/search');
        Object.entries({ part: 'snippet', channelId: c.ytChannelId, eventType: 'live', type: 'video', key: c.youtubeApiKey })
          .forEach(([k, v]) => u.searchParams.set(k, v));
        const data = await this.fetcher.json(u.href, { timeoutMs: 10000 });
        const it = data.items?.[0];
        if (it) return { video_id: it.id.videoId, title: decodeEntities(it.snippet.title), url: `https://www.youtube.com/watch?v=${it.id.videoId}` };
      } catch (e) { this.log.warn(`YouTube API: ${e.message}`); }
    }
    if (c.ytScrape && c.ytChannelUrl) {
      try { return ytParsePage(await this.fetcher.text(c.ytChannelUrl, { timeoutMs: 15000 })); } catch (e) { this.log.warn(`YouTube page: ${e.message}`); }
    }
    return null;
  }

  async rumble() {
    const c = this.settings;
    if (!c.rumbleScrape || !c.rumbleChannelUrl) return null;
    try { return rumbleParsePage(await this.fetcher.text(c.rumbleChannelUrl, { timeoutMs: 15000 })); } catch (e) {
      this.log.warn(`Rumble page: ${e.message}`);
      return null;
    }
  }

  content(s) {
    return formatLive({ title: s.msg_title, emoji: s.msg_emoji,
      ytUrl: s.notified_platforms.includes('youtube') ? s.yt_url : null,
      rumbleUrl: s.notified_platforms.includes('rumble') ? s.rumble_url : null }, new Date(s.notification_time * 1000 || this.now()));
  }

  /** One check. Returns what it did: 'posted', 'edited' or null. */
  async check() {
    const s = this.s;
    const now = this.now() / 1000;
    const yt = await this.youtube();
    let rb = await this.rumble();
    // Rumble often blocks scrapers (403). If YouTube is live, link the Rumble channel instead.
    if (!rb && yt && this.settings.rumbleScrape && this.settings.rumbleChannelUrl) rb = { title: '', url: this.settings.rumbleChannelUrl };

    if (yt) s.last_yt_seen = now;
    if (rb) s.last_rumble_seen = now;

    const ytNew = !!yt && yt.video_id !== s.yt_video_id;
    const rbNew = !!rb && rb.url !== s.rumble_url;

    // Streams that ended (after the grace period).
    if (!yt && s.yt_video_id && now - s.last_yt_seen > GRACE_PERIOD) Object.assign(s, { yt_video_id: null, yt_title: null, yt_url: null });
    if (!rb && s.rumble_url && now - s.last_rumble_seen > GRACE_PERIOD) Object.assign(s, { rumble_url: null, rumble_title: null });
    if (!s.yt_video_id && !s.rumble_url && !ytNew && !rbNew) {
      Object.assign(s, { msg_id: null, msg_channel: null, notified_platforms: [], notification_time: 0 });
    }

    const withinEdit = s.msg_id && now - s.notification_time < EDIT_WINDOW;
    let did = null;

    if (ytNew || rbNew) {
      let title = '';
      if (yt) {
        Object.assign(s, { yt_video_id: yt.video_id, yt_title: yt.title, yt_url: yt.url });
        title = yt.title;
      }
      if (rb) { if (!title) title = rb.title; Object.assign(s, { rumble_url: rb.url, rumble_title: rb.title }); }

      if (withinEdit) {
        let changed = false;
        if (yt && !s.notified_platforms.includes('youtube')) { s.notified_platforms.push('youtube'); changed = true; }
        if (rb && !s.notified_platforms.includes('rumble')) { s.notified_platforms.push('rumble'); changed = true; }
        if (changed) { await this.edit(s.msg_channel, s.msg_id, this.content(s)); did = 'edited'; }
      } else {
        const route = routeShow(title, new Date(this.now()));
        Object.assign(s, { msg_title: title, msg_emoji: route.emoji, notification_time: now,
          notified_platforms: [...(yt ? ['youtube'] : []), ...(rb ? ['rumble'] : [])] });
        s.msg_channel = route.channel;
        s.msg_id = await this.post(route.channel, this.content(s), { mentionEveryone: this.settings.mentionEveryone });
        this.log.info(`Live alert: ${route.name} -> ${route.channel}`);
        did = 'posted';
      }
    } else if (withinEdit) {
      let changed = false;
      if (yt && !s.notified_platforms.includes('youtube')) {
        Object.assign(s, { yt_video_id: yt.video_id, yt_url: yt.url, yt_title: yt.title });
        s.notified_platforms.push('youtube'); changed = true;
      }
      if (rb && !s.notified_platforms.includes('rumble')) {
        Object.assign(s, { rumble_url: rb.url, rumble_title: rb.title });
        s.notified_platforms.push('rumble'); changed = true;
      }
      if (changed) { await this.edit(s.msg_channel, s.msg_id, this.content(s)); did = 'edited'; }
    }
    this.state.set('stream', s);
    return did;
  }

  /** Report for /streamtest: what each source sees, and where it would go. Posts nothing. */
  async report() {
    const yt = await this.youtube();
    const rb = await this.rumble();
    const title = yt?.title || rb?.title || '';
    const r = title ? routeShow(title, new Date(this.now())) : null;
    return [
      `YouTube: ${yt ? `LIVE · ${yt.title} · ${yt.url}` : 'offline'}`,
      `Rumble: ${rb ? `LIVE · ${rb.title} · ${rb.url}` : 'offline'}`,
      `Would post in: ${r ? `${r.emoji} ${r.name} (${r.channel})` : '(nothing live)'}`,
    ].join('\n');
  }
}
