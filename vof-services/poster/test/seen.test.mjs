import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SeenStore } from '../seen.mjs';

test('remembers keys across restarts', () => {
  const f = join(mkdtempSync(join(tmpdir(), 'seen-')), 'sub', 'feed.json');
  const a = new SeenStore(f);
  a.add('https://a');
  assert.ok(new SeenStore(f).has('https://a'));
  assert.deepEqual(new SeenStore(f).filterNew(['https://a', 'https://b']), ['https://b']);
});

test('drops oldest beyond maxItems and old items beyond maxAgeDays', () => {
  const f = join(mkdtempSync(join(tmpdir(), 'seen-')), 'feed.json');
  let now = 0;
  const s = new SeenStore(f, { maxItems: 3, maxAgeDays: 1, now: () => now });
  for (const k of ['a', 'b', 'c', 'd']) s.add(k);
  assert.deepEqual([...s.items.keys()], ['b', 'c', 'd']);
  now = 2 * 86_400_000;
  s.add('e');
  assert.deepEqual(Object.keys(JSON.parse(readFileSync(f, 'utf8')).items), ['e']);
});
