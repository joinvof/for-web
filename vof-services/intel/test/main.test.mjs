import { test } from 'node:test';
import assert from 'node:assert/strict';
import { IntelBot } from '../main.mjs';
import { loadSettings } from '../config.mjs';
import { Fetcher } from '../feeds.mjs';
import { IntelState } from '../process.mjs';
import { Commands } from '../commands.mjs';
import { formatMetals } from '../format.mjs';
import { RSS, at, fakeVof, fakeWeb, quietLog } from './helpers.mjs';
import { byteLength } from '../../poster/vof.mjs';

function makeBot(pages, env = {}) {
  const settings = loadSettings({ METALS_API_KEY: 'MK', ...env });
  const vof = fakeVof();
  const web = fakeWeb(pages);
  let now = at('2026-12-19T09:00');
  const bot = new IntelBot({ settings, vof, fetcher: new Fetcher({ fetch: web.fetch, log: quietLog }), state: new IntelState(null, { now: () => now }), log: quietLog, now: () => now });
  return { bot, vof, web, settings, tick: ms => { now += ms; } };
}

const HEADLINES = [
  'Oil price jumps as Basra exports hit a record', 'Central Bank of Iraq auctions fewer dollars', 'Parliament delays the Iraqi budget vote',
  'BRICS summit ends without a common currency', 'Inflation cools across the eurozone', 'Kurdistan salaries paid as Iraq releases funds',
  'IMF praises reform plan in Baghdad', 'Treasury yields climb after jobs report', 'OPEC agrees to hold output steady',
  'Sanctions on Iranian tankers widened', 'Gold-backed currency idea floated by Moscow', 'Dollar index slips to a two-month low',
];
const news = n => HEADLINES.slice(0, n).map((title, i) => ({ title, url: `https://bbc.example/${i}`, at: Date.UTC(2026, 11, 19, i) }));

test('Intel Feed posts at most 8 relevant stories, newest first, into the Intel Feed channel', async () => {
  const { bot, vof } = makeBot({
    'https://feeds.bbci.co.uk/news/business': RSS([...news(12), { title: 'Celebrity cooking show returns', url: 'https://bbc.example/x' }]),
  });
  assert.equal(await bot.runNews(), 8);
  assert.equal(vof.sent.length, 8);
  assert.ok(vof.sent.every(m => m.channel === 'MarkZ Intel Feed'));
    assert.match(vof.sent[0].content, /^📰 \*\*General News\*\*\n\[Dollar index slips to a two-month low\]\(https:\/\/bbc\.example\/11\)\n\*via BBC Business\*/);
  assert.ok(!vof.sent.some(m => /Celebrity/.test(m.content)));
  // every 5th post carries a store link
  assert.match(vof.sent[4].content, /freedomforged\.coffee/);
  assert.doesNotMatch(vof.sent[3].content, /freedomforged|mrheals/);
  // next run: the 4 left over, nothing reposted
  assert.equal(await bot.runNews(), 4);
  assert.equal(await bot.runNews(), 0);
});

test('breaking news skips the queue (after the first run)', async () => {
  const pages = { 'https://feeds.bbci.co.uk/news/business': RSS(news(10)) };
  const { bot, vof, web } = makeBot(pages);
  await bot.runNews();
  pages['https://feeds.bbci.co.uk/news/business'] = RSS([{ title: 'BREAKING: Iraq central bank changes rate', url: 'https://bbc.example/b', at: Date.UTC(2026, 11, 1) }]);
  const n = vof.sent.length;
  await bot.runNews();
  const newPosts = vof.sent.slice(n).map(m => m.content);
  assert.ok(newPosts.some(c => /BREAKING/.test(c)), 'old-dated breaking story still posted');
  void web;
});

test('Dinar Guru Roundup leaves out MarkZ and adds the disclaimer', async () => {
  const { bot, vof } = makeBot({
    'https://dinardetectives.com/news/feed': RSS([
      { title: 'Bruce: Iraq rate change soon', url: 'https://dd.example/1' },
      { title: 'MarkZ: dinar update', url: 'https://dd.example/2' },
    ]),
    'https://dinarrecaps.com/': RSS([{ title: 'Frank26 on the IQD', url: 'https://dr.example/1', desc: 'from Mark Z show' }, { title: 'Militia Man on the Iraqi dinar', url: 'https://dr.example/2' }]),
  });
  assert.equal(await bot.runGuru(), 2);
  assert.ok(vof.sent.every(m => m.channel === 'Dinar Guru Roundup'));
  assert.ok(!vof.sent.some(m => /MarkZ: dinar|Frank26/.test(m.content)));
  assert.ok(vof.sent.every(m => /Views expressed are those of the individual guru/.test(m.content)));
});

test('metals: posts once a day at 9 AM Eastern, formatted, and caches the price', async () => {
  const { bot, vof, web, tick } = makeBot({ 'https://api.metals.dev/': { status: 'success', metals: { gold: 2650.5, silver: 31.2, platinum: 950, palladium: 1012.75 } } });
  tick(-60000); // 8:59
  assert.equal(bot.metalsDue(), false);
  tick(60000);
  assert.equal(bot.metalsDue(), '2026-12-19');
  await bot.runMetals();
  bot.state.set('metals_last', '2026-12-19');
  assert.equal(bot.metalsDue(), false);
  const c = vof.sent[0].content;
  assert.equal(vof.sent[0].channel, 'Precious Metals');
  assert.match(c, /Saturday, December 19 · 09:00 AM ET/);
  assert.match(c, /🥇 Gold\s+\$ +2,650\.50\/oz/);
  assert.match(c, /Miles Franklin/);
  await bot.metalPrices();
  assert.equal(web.calls.length, 1, 'second request served from cache');
  tick(4 * 3600000);
  assert.equal(bot.metalsDue(), false, 'too late in the day, and already posted');
});

test('metals message fits VOF and handles missing prices', () => {
  const c = formatMetals({ metals: { gold: 1, silver: null, gold_close: 0.5 } });
  assert.match(c, /Silver\s+N\/A/);
  assert.match(c, /▲ 100\.00%/);
  assert.ok(byteLength(c) < 2000);
});

test('a failing job is logged and reported once to the alert channel', async () => {
  const { bot, vof } = makeBot({}, { ALERT_CHANNEL: 'Admin Hub', METALS_API_KEY: '' });
  await bot.job('Precious Metals', () => bot.runMetals());
  await bot.job('Precious Metals', () => bot.runMetals());
  assert.equal(vof.sent.length, 1);
  assert.match(vof.sent[0].content, /ALERT Precious Metals failed METALS_API_KEY is not set/);
});

test('dry run prints and posts nothing', async () => {
  const { bot, vof } = makeBot({ 'https://feeds.bbci.co.uk/news/business': RSS(news(3)) });
  const lines = [];
  bot.settings.dryRun = true;
  bot.log = { info: l => lines.push(l), warn() {}, error() {} };
  await bot.runNews();
  assert.equal(vof.sent.length, 0);
  assert.ok(lines.some(l => /would post in MarkZ Intel Feed/.test(l)));
});

test('chat commands answer /metals and /news, ignore the bot itself and repeats', async () => {
  const replies = [];
  const c = new Commands({ wsUrl: 'x', token: 'T', botId: 'BOT', log: quietLog, WebSocketImpl: null,
    handlers: { '/metals': async () => 'PRICES', '/news': async () => 'NEWS' } });
  c.reply = async (ch, id, text) => replies.push({ ch, id, text });
  assert.equal(await c.onMessage({ _id: 'm1', channel: 'C', author: 'U', content: '/metals please' }), 'PRICES');
  assert.equal(await c.onMessage({ _id: 'm2', channel: 'C', author: 'U', content: '/metals' }), null, 'cooldown');
  assert.equal(await c.onMessage({ _id: 'm3', channel: 'C', author: 'BOT', content: '/news' }), null);
  assert.equal(await c.onMessage({ _id: 'm4', channel: 'C', author: 'U', content: 'hello' }), null);
  assert.deepEqual(replies, [{ ch: 'C', id: 'm1', text: 'PRICES' }]);
});
