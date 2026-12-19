// VOF message layouts. Same content as the Telegram posts, written in VOF Markdown
// instead of Telegram HTML; Telegram's inline buttons became links.

import { escapeMarkdown, link, quietUrl } from '../poster/vof.mjs';
import { BRANDS, CATEGORIES, GURU_DISCLAIMER, METALS_PARTNER } from './config.mjs';

/** One headline. The link previews (VOF shows a card), like Telegram did. */
export function formatArticle(a, { promo = '', disclaimer = false } = {}) {
  const cat = CATEGORIES[a.category] ?? CATEGORIES.general;
  const lines = [`${cat.emoji} **${cat.label}**`, link(a.title, a.url, { preview: true })];
  if (a.source_name) lines.push(`*via ${escapeMarkdown(a.source_name)}*`);
  if (disclaimer) lines.push('', `*${GURU_DISCLAIMER}*`);
  if (promo) lines.push('', promo);
  return lines.join('\n');
}

/** Store promo for the n-th promo slot: alternates Freedom Forged Coffee / MrHeals. */
export function promoLine(slot, pick = arr => arr[Math.floor(Math.random() * arr.length)]) {
  const brand = BRANDS[(slot - 1) % BRANDS.length];
  const text = pick(brand.promos);
  return `${link(text, brand.url)}`;
}

const ET_DATE = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York', weekday: 'long', month: 'long', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: true,
});
const ET_SHORT = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', month: '2-digit', day: '2-digit', year: 'numeric' });

export function formatMetals(data, when = new Date()) {
  const m = data?.metals ?? {};
  const row = (sym, emoji, name) => {
    const price = Number(m[sym]);
    if (!Number.isFinite(price) || !price) return `${emoji} ${name.padEnd(10)} N/A`;
    const prev = Number(m[`${sym}_close`] ?? m[`${sym}_24h`]);
    let s = `${emoji} ${name.padEnd(10)} $${price.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).padStart(10)}/oz`;
    if (Number.isFinite(prev) && prev) {
      const chg = ((price - prev) / prev) * 100;
      s += `  ${chg >= 0 ? '▲' : '▼'} ${Math.abs(chg).toFixed(2)}%`;
    }
    return s;
  };
  const p = Object.fromEntries(ET_DATE.formatToParts(when).map(x => [x.type, x.value]));
  return [
    '🪙 **Precious Metals — Live Prices**',
    `*${p.weekday}, ${p.month} ${p.day} · ${p.hour}:${p.minute} ${p.dayPeriod} ET*`,
    '```',
    row('gold', '🥇', 'Gold'),
    row('silver', '🥈', 'Silver'),
    row('platinum', '🔵', 'Platinum'),
    row('palladium', '⚫', 'Palladium'),
    '```',
    ...METALS_PARTNER,
  ].join('\n');
}

/** Live stream alert. YouTube gets a preview card; Rumble is a plain link. */
export function formatLive({ title, emoji, ytUrl, rumbleUrl }, when = new Date()) {
  const links = [];
  if (ytUrl) links.push(`▶️ ${link('Watch on YouTube', ytUrl, { preview: true })}`);
  if (rumbleUrl) links.push(`▶️ ${link('Watch on Rumble', rumbleUrl)}`);
  return [
    '🔴 **MarkZ is LIVE!**',
    '',
    `${emoji} ${escapeMarkdown(title || 'MarkZ Live Stream')}`,
    ET_SHORT.format(when),
    '',
    links.join('   ') || quietUrl('https://www.youtube.com/@theoriginalmarkz/streams'),
  ].join('\n');
}

export function formatHeadlines(recent, n = 5) {
  if (!recent.length) return 'No recent headlines yet.';
  return ['📰 **Latest Headlines**', ...recent.slice(0, n).map(a =>
    `• ${link(a.title, a.url)}${a.source_name ? ` · *${escapeMarkdown(a.source_name)}*` : ''}`)].join('\n');
}
