import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { IntelState, categorize, fingerprint, isBreaking, isRelevant, processArticles, similarity } from '../process.mjs';

const art = (title, extra = {}) => ({ title, url: `https://n.example/${encodeURIComponent(title)}`, description: '', source_name: 'BBC', published_at: 1797681600, ...extra });

test('relevance, breaking and categories match the Telegram bot', () => {
  assert.ok(isRelevant(art('Central Bank of Iraq raises rate')));
  assert.ok(!isRelevant(art('Local team wins football final')));
  assert.ok(isBreaking(art('BREAKING: Iraq passes budget')));
  assert.equal(categorize(art('Federal Reserve holds interest rate')), 'central_banks');
  assert.equal(categorize(art('Dinar gains against dollar')), 'forex_currency');
  assert.equal(categorize(art('Baghdad hosts summit')), 'geopolitics');
  assert.equal(categorize(art('Senate passes inflation bill')), 'us_politics');
  assert.equal(categorize(art('Inflation slows in Japan')), 'general');
});

test('similarity equals Python difflib ratio', () => {
  assert.equal(similarity('fed raises interest rates by 25 basis points', 'fed raises interest rate by 25 basis points'), 0.9885057471264368);
  assert.equal(similarity('iraq central bank sets new exchange rate', 'brics leaders meet in russia to discuss currency'), 0.18181818181818182);
  assert.equal(similarity('abcabcab', 'bcabca'), 0.8571428571428571);
  assert.equal(similarity('', 'x'), 0);
});

test('dedups by URL, by title fingerprint and by similar titles', () => {
  const s = new IntelState(null);
  const { fresh } = processArticles([
    art('Iraq central bank sets new exchange rate'),
    art('Iraq central bank sets new exchange rate', { url: 'https://other.example/1' }), // same title elsewhere
    art('Iraq Central Bank sets new exchange rates', { url: 'https://other.example/2' }), // near-identical
    art('BRICS leaders discuss currency'),
    art('Iraq central bank sets new exchange rate'), // same URL
  ], s);
  assert.deepEqual(fresh.map(a => a.title), ['Iraq central bank sets new exchange rate', 'BRICS leaders discuss currency']);
  assert.equal(fingerprint('  Iraq  CENTRAL bank '), fingerprint('iraq central bank'));
});

test('pending queue: newest first, posted removed, stale dropped; state survives restart and purges after 7 days', () => {
  const file = join(mkdtempSync(join(tmpdir(), 'intel-')), 'state.json');
  let now = Date.UTC(2026, 11, 19, 12);
  const s = new IntelState(file, { now: () => now });
  processArticles([art('Iraq one', { published_at: 100 }), art('Iraq two news', { published_at: 300 }), art('Iraq three story', { published_at: 200 })], s);
  const next = s.nextPending('news', 2);
  assert.deepEqual(next.map(a => a.title), ['Iraq two news', 'Iraq three story']);
  s.markPosted('news', next[0]);
  s.save();
  const s2 = new IntelState(file, { now: () => now });
  assert.equal(s2.data.pending.news.length, 2);
  assert.ok(s2.exists(art('Iraq one').url, 'x'));
  now += 3 * 86400000;
  assert.equal(s2.nextPending('news', 5).length, 0, 'older than 48h is dropped');
  now += 5 * 86400000;
  s2.save();
  assert.ok(!s2.exists(art('Iraq one').url, 'x'), 'forgotten after 7 days');
});
