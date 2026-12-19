import { test } from 'node:test';
import assert from 'node:assert/strict';
import { byteLength, clipBytes, clipChars, escapeMarkdown, link, packBlocks, quietUrl, splitText } from '../text.mjs';

test('byteLength counts UTF-8 bytes, like Stoat', () => {
  assert.equal(byteLength('abc'), 3);
  assert.equal(byteLength('’'), 3); // curly apostrophe
  assert.equal(byteLength('📰'), 4);
});

test('short text is one part', () => {
  assert.deepEqual(splitText('hello'), ['hello']);
  assert.deepEqual(splitText('   '), []);
});

test('splits at line breaks and every part fits in bytes', () => {
  const lines = Array.from({ length: 200 }, (_, i) => `– Article number ${i} about the economy ’quoted’ 📰`);
  const parts = splitText(lines.join('\n'), 2000);
  assert.ok(parts.length > 1);
  for (const p of parts) assert.ok(byteLength(p) <= 2000, `part is ${byteLength(p)} bytes`);
  // No line was broken in half.
  const back = parts.join('\n').split('\n');
  assert.deepEqual(back, lines);
});

test('prefers blank lines over single line breaks', () => {
  const a = 'a'.repeat(900), b = 'b'.repeat(900), c = 'c'.repeat(900);
  const parts = splitText(`${a}\n${b}\n\n${c}`, 2000);
  assert.deepEqual(parts, [`${a}\n${b}`, c]);
});

test('hard-cuts text with no spaces without breaking an emoji', () => {
  const parts = splitText('😀'.repeat(1000), 2000);
  for (const p of parts) {
    assert.ok(byteLength(p) <= 2000);
    assert.ok(!p.includes('\uFFFD'));
    assert.equal(p.length % 2, 0); // whole surrogate pairs only
  }
  assert.equal(parts.join(''), '😀'.repeat(1000));
});

test('never cuts inside a markdown link', () => {
  const words = 'word '.repeat(370);
  const linkText = '[a long title with spaces in it](<https://example.com/some/path>)';
  const parts = splitText(words + linkText + ' tail '.repeat(20), 1900 + 4);
  assert.ok(parts.some(p => p.includes(linkText)), 'link kept whole');
});

test('closes and reopens code blocks across parts', () => {
  const code = Array.from({ length: 150 }, (_, i) => `line ${i} of the log output`).join('\n');
  const parts = splitText('Log:\n```js\n' + code + '\n```', 2000);
  assert.ok(parts.length > 1);
  for (const p of parts) {
    assert.equal((p.match(/```/g) ?? []).length % 2, 0, 'balanced fences');
    assert.ok(byteLength(p) <= 2000);
  }
  assert.ok(parts[1].startsWith('```js\n'));
});

test('packBlocks keeps blocks whole, header/cont header, footer last', () => {
  const items = Array.from({ length: 40 }, (_, i) => `– [Story ${i}](<https://news.example/${i}>) ` + 'x'.repeat(60));
  const parts = packBlocks(items, { maxBytes: 1000, header: '**Intel Feed**\n', contHeader: '**Intel Feed (cont.)**\n', footer: '\n\n_Shared by VOF_' });
  assert.ok(parts.length > 1);
  assert.ok(parts[0].startsWith('**Intel Feed**\n'));
  assert.ok(parts[1].startsWith('**Intel Feed (cont.)**\n'));
  assert.ok(parts.at(-1).endsWith('_Shared by VOF_'));
  assert.equal(parts.filter(p => p.includes('Shared by VOF')).length, 1);
  for (const p of parts) assert.ok(byteLength(p) <= 1000);
  const all = parts.join('\n');
  for (const it of items) assert.ok(all.includes(it));
});

test('packBlocks splits a single oversized block', () => {
  const parts = packBlocks(['y '.repeat(1500)], { maxBytes: 1000, header: 'H\n' });
  for (const p of parts) assert.ok(byteLength(p) <= 1000);
  assert.ok(parts[0].startsWith('H\n'));
  assert.deepEqual(packBlocks([]), []);
});

test('escaping and links', () => {
  assert.equal(escapeMarkdown('Price $5 *now* <@x> [hi] ||spoiler||'), 'Price \\$5 \\*now\\* \\<@x\\> \\[hi\\] \\|\\|spoiler\\|\\|');
  assert.equal(escapeMarkdown('# not a heading'), '\\# not a heading');
  assert.equal(link('Iraq ’news’', 'https://x.com/a b'), '[Iraq ’news’](<https://x.com/a%20b>)');
  assert.equal(link('Video', 'https://youtu.be/abc', { preview: true }), '[Video](https://youtu.be/abc)');
  assert.equal(quietUrl('https://a.com/(x)'), '<https://a.com/%28x%29>');
});

test('clip helpers', () => {
  assert.equal(clipChars('abcdef', 4), 'abc…');
  assert.equal(clipChars('abc', 4), 'abc');
  const c = clipBytes('😀😀😀', 9);
  assert.ok(byteLength(c) <= 9);
  assert.equal(c, '😀…');
});
