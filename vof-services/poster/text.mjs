// Text helpers for VOF (Stoat) messages: byte-accurate splitting and Markdown escaping.
//
// Stoat checks message length in UTF-8 BYTES, not characters, and counts embed
// descriptions toward the same cap (default 2000). An emoji is 4 bytes and a curly
// apostrophe is 3, so a "1900 character" post can still be refused. Everything here
// measures bytes.

const enc = new TextEncoder();

/** UTF-8 byte length of a string. */
export function byteLength(s) {
  return enc.encode(String(s ?? '')).length;
}

/** Cut a string to at most maxBytes UTF-8 bytes without breaking a character. */
export function clipBytes(s, maxBytes, ellipsis = '…') {
  s = String(s ?? '');
  if (byteLength(s) <= maxBytes) return s;
  const room = maxBytes - byteLength(ellipsis);
  let out = '';
  let used = 0;
  for (const ch of s) {
    const b = byteLength(ch);
    if (used + b > room) break;
    out += ch;
    used += b;
  }
  return out + ellipsis;
}

/** Cut a string to at most n characters (code points), for fields Stoat counts in characters. */
export function clipChars(s, n, ellipsis = '…') {
  const chars = Array.from(String(s ?? ''));
  return chars.length > n ? chars.slice(0, n - 1).join('') + ellipsis : chars.join('');
}

/** Escape characters VOF's Markdown would treat as formatting
 *  ($ = math, || = spoiler, < = mentions/links, # at line start = heading). */
export function escapeMarkdown(s) {
  return String(s ?? '')
    .replace(/([\\`*_~|$<>\[\]])/g, '\\$1')
    .replace(/^(\s*)(#|>|-|\d+\.)(\s)/gm, '$1\\$2$3');
}

/** Make a URL safe inside Markdown link syntax. */
export function safeUrl(u) {
  return String(u ?? '').trim().replace(/[<>\s()]/g, c => ({ '(': '%28', ')': '%29' })[c] ?? encodeURIComponent(c));
}

/** A Markdown link. By default the URL is wrapped in <...> so VOF does not add a
 *  preview card for it; pass {preview: true} to let it embed (e.g. a video). */
export function link(text, url, { preview = false } = {}) {
  const u = safeUrl(url);
  return `[${escapeMarkdown(text)}](${preview ? u : `<${u}>`})`;
}

/** A bare URL that won't get a preview card. */
export function quietUrl(url) {
  return `<${safeUrl(url)}>`;
}

const FENCE = /^```(.*)$/;

/** Is the text left inside an open ``` code block? Returns the fence's language
 *  ('' for none) when open, or null when closed. */
function openFence(text) {
  let open = null;
  for (const line of text.split('\n')) {
    const m = line.trim().match(FENCE);
    if (m) open = open === null ? m[1].trim() : null;
  }
  return open;
}

/** Longest prefix of s that fits in maxBytes, whole characters only. */
function fitPrefix(s, maxBytes) {
  let used = 0;
  let i = 0;
  for (const ch of s) {
    const b = byteLength(ch);
    if (used + b > maxBytes) break;
    used += b;
    i += ch.length;
  }
  return s.slice(0, i);
}

/**
 * Split text into parts that each fit in maxBytes.
 * Cuts at a blank line, then a line break, then a space, never inside a character
 * or a Markdown link, and closes/reopens ``` code blocks across parts.
 */
export function splitText(text, maxBytes = 2000) {
  text = String(text ?? '').replace(/\r\n?/g, '\n').trim();
  if (!text) return [];
  if (maxBytes < 64) throw new Error('maxBytes is too small to split into');
  const parts = [];
  let rest = text;
  while (byteLength(rest) > maxBytes) {
    // Leave room to close a code block (\n```) if the cut lands inside one.
    const window = fitPrefix(rest, maxBytes - 4);
    let cut = bestCut(window);
    let head = rest.slice(0, cut).replace(/\s+$/, '');
    let tail = rest.slice(cut).replace(/^\s+/, '');
    if (!head) { // nothing sensible to cut at: hard cut
      head = window;
      tail = rest.slice(window.length);
    }
    const lang = openFence(head);
    if (lang !== null) {
      head += '\n```';
      tail = '```' + lang + '\n' + tail;
    }
    parts.push(head);
    rest = tail;
  }
  if (rest.trim()) parts.push(rest);
  return parts;
}

function bestCut(window) {
  const min = Math.floor(window.length * 0.3); // don't make tiny parts
  for (const sep of ['\n\n', '\n', ' ']) {
    let at = window.lastIndexOf(sep);
    while (at > min && insideLink(window, at)) at = window.lastIndexOf(sep, at - 1);
    if (at > min) return at + sep.length;
  }
  // No separator: cut before an unfinished link if there is one, else at the end.
  const open = window.lastIndexOf('[');
  if (open > min && insideLink(window, window.length)) return open;
  return window.length;
}

/** Is position i inside a [text](url) link? */
function insideLink(s, i) {
  const before = s.slice(0, i);
  const open = before.lastIndexOf('[');
  if (open === -1) return false;
  const after = before.slice(open);
  // Inside "[text" or "[text](url" that hasn't closed yet.
  if (!after.includes(']')) return true;
  const paren = after.indexOf('](');
  return paren !== -1 && !after.slice(paren).includes(')');
}

/**
 * Pack whole blocks (e.g. one line per article) into as few messages as possible,
 * never splitting a block. Each message starts with `header` (the first) or
 * `contHeader` (the rest); `footer` goes on the last one only. A block too big
 * for one message on its own is split with splitText.
 */
export function packBlocks(blocks, { maxBytes = 2000, header = '', contHeader = header, footer = '', joiner = '\n' } = {}) {
  const items = blocks.map(b => String(b ?? '').trim()).filter(Boolean);
  const parts = [];
  let cur = header;
  let curHasItems = false;
  if (!items.length) return [];
  const fits = s => byteLength(s) <= maxBytes;

  for (const item of items) {
    const next = curHasItems ? cur + joiner + item : cur + item;
    if (fits(next + footer)) { cur = next; curHasItems = true; continue; }
    if (curHasItems) {
      parts.push(cur);
      cur = contHeader;
      curHasItems = false;
      if (fits(cur + item + footer)) { cur += item; curHasItems = true; continue; }
    }
    // Block alone is too large: split it, keeping the header on its first piece.
    if (maxBytes - byteLength(cur) - byteLength(footer) < 200) { parts.push(cur); cur = ''; }
    const pieces = splitText(item, maxBytes - byteLength(cur) - byteLength(footer));
    pieces.forEach((p, i) => {
      if (i < pieces.length - 1) { parts.push(cur + p); cur = contHeader; }
      else { cur += p; curHasItems = true; }
    });
  }
  parts.push(cur + footer);
  return parts.map(p => p.trim()).filter(Boolean);
}
