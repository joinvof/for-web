import { test } from 'node:test';
import assert from 'node:assert/strict';
import { IntelState } from '../process.mjs';
import { StreamChecker, routeShow, rumbleParsePage, ytParsePage } from '../streams.mjs';
import { Fetcher } from '../feeds.mjs';
import { at, quietLog } from './helpers.mjs';

const ytPage = (id, title) => `<html><script>var ytInitialData = ${JSON.stringify({ contents: { tabs: [{ items: [
  { videoRenderer: { videoId: 'OLD1', title: { runs: [{ text: 'Old show' }] }, thumbnailOverlays: [{ thumbnailOverlayTimeStatusRenderer: { style: 'DEFAULT' } }] } },
  ...(id ? [{ videoRenderer: { videoId: id, title: { runs: [{ text: title }] }, thumbnailOverlays: [{ thumbnailOverlayTimeStatusRenderer: { style: 'LIVE' } }] } }] : []),
] }] } })};</script></html>`;

test('finds the LIVE video in the YouTube page data', () => {
  assert.deepEqual(ytParsePage(ytPage('ABC123', 'Coffee with MarkZ 12/16')), { video_id: 'ABC123', title: 'Coffee with MarkZ 12/16', url: 'https://www.youtube.com/watch?v=ABC123' });
  assert.equal(ytParsePage(ytPage(null)), null);
  assert.equal(ytParsePage('<html>nothing</html>'), null);
});

test('finds a live Rumble stream', () => {
  const html = `<li class="video-listing-entry"><div class="video-item video-item--live"><a class="video-item--a" href="/v5abc-coffee-with-markz.html">
    <h3 class="video-item--title">Coffee with MarkZ &amp; friends</h3></a></div></li>`;
  assert.deepEqual(rumbleParsePage(html), { title: 'Coffee with MarkZ & friends', url: 'https://rumble.com/v5abc-coffee-with-markz.html' });
  assert.equal(rumbleParsePage('<div>no streams</div>'), null);
});

test('routes shows by title, then by time slot (Eastern), else Announcements', () => {
  const wed = d => new Date(at(`2026-12-16T${d}`)); // a Wednesday
  const thu = d => new Date(at(`2026-12-17T${d}`));
  assert.equal(routeShow('Coffee with MarkZ', thu('20:00')).channel, 'coffee');
  assert.equal(routeShow('Evening News', wed('18:30')).channel, 'evening');
  assert.equal(routeShow('MarkZ Evening News', thu('18:30')).channel, 'announcements', 'Evening News title only counts on Wednesday');
  assert.equal(routeShow('Live with MarkZ', wed('20:00')).channel, 'whiskey');
  assert.equal(routeShow('Live with MarkZ', thu('10:00')).channel, 'coffee');
  assert.equal(routeShow('Special Saturday stream', new Date(at('2026-12-19T10:00'))).channel, 'announcements');
});

function rig(pages) {
  let now = at('2026-12-17T09:05');
  const posts = [], edits = [];
  const web = { yt: pages.yt ?? null, rumble: pages.rumble ?? null };
  const fetcher = new Fetcher({ log: quietLog, fetch: async url => {
    const body = url.includes('youtube') ? web.yt : web.rumble;
    return body == null ? { ok: false, status: 403, text: async () => '' } : { ok: true, status: 200, text: async () => body };
  } });
  const settings = { ytScrape: true, ytChannelUrl: 'https://www.youtube.com/@theoriginalmarkz/streams', rumbleScrape: true,
    rumbleChannelUrl: 'https://rumble.com/c/theoriginalmarkz/livestreams', mentionEveryone: false };
  const sc = new StreamChecker({ settings, fetcher, state: new IntelState(null), log: quietLog, now: () => now,
    post: async (ch, content) => { posts.push({ ch, content }); return `M${posts.length}`; },
    edit: async (ch, id, content) => { edits.push({ ch, id, content }); } });
  return { sc, posts, edits, web, tick: s => { now += s * 1000; } };
}

test('posts once when a stream starts, not again while it runs or after a short drop', async () => {
  const r = rig({ yt: ytPage('V1', 'Coffee with MarkZ') });
  assert.equal(await r.sc.check(), 'posted');
  assert.equal(r.posts[0].ch, 'coffee');
  assert.match(r.posts[0].content, /MarkZ is LIVE/);
  assert.match(r.posts[0].content, /\[Watch on YouTube\]\(https:\/\/www\.youtube\.com\/watch\?v=V1\)/);
  assert.match(r.posts[0].content, /Watch on Rumble\]\(<https:\/\/rumble\.com\/c\/theoriginalmarkz\/livestreams>\)/, 'Rumble blocked: channel link');
  r.tick(120); assert.equal(await r.sc.check(), null);
  r.web.yt = ytPage(null); r.tick(120); assert.equal(await r.sc.check(), null); // dropped
  r.web.yt = ytPage('V1', 'Coffee with MarkZ'); r.tick(120); assert.equal(await r.sc.check(), null); // back
  assert.equal(r.posts.length, 1);
});

test('second platform within 5 minutes edits the same post', async () => {
  const r = rig({ rumble: `<div class="video-item--live"><a href="/v9-live.html"><span class="video-item--title">Coffee with MarkZ</span></a></div>` });
  r.web.yt = ytPage(null);
  assert.equal(await r.sc.check(), 'posted');
  assert.doesNotMatch(r.posts[0].content, /YouTube/);
  r.web.yt = ytPage('V2', 'Coffee with MarkZ'); r.tick(120);
  assert.equal(await r.sc.check(), 'edited');
  assert.equal(r.edits[0].id, 'M1');
  assert.match(r.edits[0].content, /Watch on YouTube.*Watch on Rumble/s);
});

test('a new stream after the last one ended gets a new post', async () => {
  const r = rig({ yt: ytPage('V1', 'Coffee with MarkZ') });
  await r.sc.check();
  r.web.yt = ytPage(null); r.web.rumble = null;
  for (let i = 0; i < 4; i++) { r.tick(120); await r.sc.check(); } // > 5 min offline
  r.web.yt = ytPage('V3', 'Coffee with MarkZ part 2'); r.tick(3600);
  assert.equal(await r.sc.check(), 'posted');
  assert.equal(r.posts.length, 2);
});
