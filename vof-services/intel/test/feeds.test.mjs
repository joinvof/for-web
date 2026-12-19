import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Fetcher, decodeEntities, parseFeed, plainText } from '../feeds.mjs';
import { fakeWeb, quietLog } from './helpers.mjs';

test('parses RSS 2.0 with CDATA, entities and HTML in the description', () => {
  const xml = `<rss><channel><item>
    <title><![CDATA[Iraq’s CBI & the dinar]]></title>
    <link>https://www.bbc.co.uk/news/a1</link>
    <description>&lt;p&gt;The &lt;b&gt;Central Bank&lt;/b&gt; said&amp;hellip;&lt;/p&gt;</description>
    <pubDate>Sat, 19 Dec 2026 12:00:00 GMT</pubDate>
  </item><item><title>No link</title></item></channel></rss>`;
  const items = parseFeed(xml);
  assert.equal(items.length, 1);
  assert.equal(items[0].title, 'Iraq’s CBI & the dinar');
  assert.equal(items[0].url, 'https://www.bbc.co.uk/news/a1');
  assert.equal(items[0].description, 'The Central Bank said…');
  assert.equal(items[0].published_at, Date.UTC(2026, 11, 19, 12) / 1000);
});

test('parses Atom entries with link href', () => {
  const xml = `<feed xmlns="http://www.w3.org/2005/Atom"><entry>
    <title type="html">BRICS currency talks</title>
    <link rel="replies" href="https://x.com/comments"/><link rel="alternate" href="https://news.example/brics?a=1&amp;b=2"/>
    <updated>2026-12-19T10:00:00Z</updated><summary>Leaders met.</summary></entry></feed>`;
  const [a] = parseFeed(xml);
  assert.equal(a.url, 'https://news.example/brics?a=1&b=2');
  assert.equal(a.description, 'Leaders met.');
});

test('entity decoding', () => {
  assert.equal(decodeEntities('&#8217;&#x2019;&quot;&unknown;'), '’’"&unknown;');
  assert.equal(plainText('<a href="x">Hi</a>  there'), 'Hi there');
});

test('a broken feed returns nothing instead of failing the run', async () => {
  const web = fakeWeb({});
  const f = new Fetcher({ fetch: web.fetch, log: quietLog });
  assert.deepEqual(await f.rss({ url: 'https://down.example/rss', name: 'Down' }), []);
});

test('scrapes CBI-style news links, absolute URLs, no duplicates', async () => {
  const html = `<div class="news-item"><a href="/news/view/123">Central Bank of Iraq announces new auction rules</a></div>
    <a href="/news/view/123">Central Bank of Iraq announces new auction rules</a>
    <a href="/about">About the Central Bank of Iraq page</a><a href="/news/view/9">Short</a>`;
  const f = new Fetcher({ fetch: fakeWeb({ 'https://cbi.iq/': html }).fetch, log: quietLog });
  const r = await f.scrape({ url: 'https://cbi.iq/news/view/section/1', name: 'CBI Iraq', baseUrl: 'https://cbi.iq', hrefMatch: /\/news\// });
  assert.deepEqual(r.map(a => a.url), ['https://cbi.iq/news/view/123']);
  assert.equal(r[0].source_name, 'CBI Iraq');
});

test('NewsAPI results are normalized and [Removed] skipped', async () => {
  const web = fakeWeb({ 'https://newsapi.org/': { articles: [
    { title: '[Removed]', url: 'https://x' },
    { title: 'Iraq budget passes', url: 'https://r.example/1', publishedAt: '2026-12-19T11:00:00Z', source: { name: 'Reuters' } },
  ] } });
  const r = await new Fetcher({ fetch: web.fetch, log: quietLog }).newsapi('KEY');
  assert.equal(r.length, 4); // same article from each of the 4 queries (dedup happens later)
  assert.equal(r[0].source_name, 'Reuters');
  assert.ok(web.calls[0].includes('apiKey=KEY'));
});
