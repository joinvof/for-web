// Turn a fetched page into a small, safe article description.
//
// Mozilla Readability (the engine behind Firefox Reader View) finds the
// article. We then convert its HTML into plain JSON blocks (paragraphs,
// headings, lists, quotes, images) so the app never renders any HTML from
// the site: no scripts, styles, iframes, trackers or forms can get through.

import { Readability } from "@mozilla/readability";
import { JSDOM, VirtualConsole } from "jsdom";

const MAX_BLOCKS = 600;
const MAX_TEXT = 200_000;
const SHORT_TEXT = 700; // under this we flag the article as "probably a preview"

const quietConsole = new VirtualConsole();

/** @param {string} s */
const squash = (s) => s.replace(/\s+/g, " ");

/**
 * Make an absolute http(s) URL or nothing.
 * @param {string | null | undefined} value
 * @param {string} base
 */
function absolute(value, base) {
  if (!value) return undefined;
  try {
    const u = new URL(value.trim(), base);
    if (u.protocol === "http:" || u.protocol === "https:") return u.toString();
  } catch {
    /* ignore */
  }
  return undefined;
}

/**
 * Best image source from src / data-src / srcset.
 * @param {Element} img
 * @param {string} base
 */
function imageSource(img, base) {
  const srcset = img.getAttribute("srcset") || img.getAttribute("data-srcset");
  if (srcset) {
    let best;
    let bestW = 0;
    for (const part of srcset.split(",")) {
      const [u, d] = part.trim().split(/\s+/);
      const w = d ? parseFloat(d) * (d.endsWith("x") ? 1000 : 1) : 1;
      if (u && w >= bestW && w <= 2400) {
        best = u;
        bestW = w;
      }
    }
    const abs = absolute(best, base);
    if (abs) return abs;
  }
  for (const attr of ["src", "data-src", "data-original", "data-lazy-src"]) {
    const v = img.getAttribute(attr);
    if (v && !v.startsWith("data:")) {
      const abs = absolute(v, base);
      if (abs) return abs;
    }
  }
  return undefined;
}

/**
 * @typedef {{ x: string, h?: string, b?: true, i?: true }} Seg
 * @typedef {{ t: "p" | "quote", c: Seg[] } | { t: "h", l: 2 | 3 | 4, c: Seg[] } | { t: "ul" | "ol", items: Seg[][] } | { t: "img", src: string, alt?: string, cap?: string } | { t: "pre", x: string }} Block
 */

/**
 * Converts the Readability output into JSON blocks.
 */
class Builder {
  /** @param {string} base */
  constructor(base) {
    this.base = base;
    /** @type {Block[]} */
    this.blocks = [];
    this.chars = 0;
    this.seenImages = new Set();
  }

  full() {
    return this.blocks.length >= MAX_BLOCKS || this.chars >= MAX_TEXT;
  }

  /** @param {Block} block */
  push(block) {
    if (this.full()) return;
    this.blocks.push(block);
  }

  /**
   * Inline content of an element. Images found inside are collected.
   * @param {{ childNodes: ArrayLike<Node> }} node
   * @param {{ h?: string, b?: true, i?: true }} marks
   * @param {Seg[]} out
   * @param {Block[]} images
   */
  inline(node, marks, out, images) {
    for (const child of node.childNodes) {
      if (child.nodeType === 3) {
        const text = squash(child.textContent || "");
        if (!text) continue;
        const last = out[out.length - 1];
        if (last && last.h === marks.h && last.b === marks.b && last.i === marks.i) {
          last.x += text;
        } else {
          out.push({ x: text, ...marks });
        }
        this.chars += text.length;
      } else if (child.nodeType === 1) {
        const el = /** @type {Element} */ (child);
        const tag = el.tagName.toLowerCase();
        if (tag === "br") {
          out.push({ x: "\n", ...marks });
        } else if (tag === "img") {
          const img = this.image(el);
          if (img) images.push(img);
        } else if (tag === "a") {
          const href = absolute(el.getAttribute("href"), this.base);
          this.inline(el, href ? { ...marks, h: href } : marks, out, images);
        } else if (tag === "strong" || tag === "b") {
          this.inline(el, { ...marks, b: true }, out, images);
        } else if (tag === "em" || tag === "i" || tag === "cite") {
          this.inline(el, { ...marks, i: true }, out, images);
        } else if (!["script", "style", "noscript", "iframe", "svg", "button", "form", "input", "select", "textarea", "video", "audio", "object", "embed"].includes(tag)) {
          this.inline(el, marks, out, images);
        }
      }
    }
    return out;
  }

  /** @param {Seg[]} segs */
  static trim(segs) {
    if (!segs.length) return segs;
    segs[0].x = segs[0].x.replace(/^[ \n]+/, "");
    const last = segs[segs.length - 1];
    last.x = last.x.replace(/[ \n]+$/, "");
    return segs.filter((s) => s.x.length);
  }

  /** @param {Element} el */
  image(el) {
    const src = imageSource(el, this.base);
    if (!src || this.seenImages.has(src)) return undefined;
    const w = Number(el.getAttribute("width") || 0);
    const h = Number(el.getAttribute("height") || 0);
    if ((w && w < 80) || (h && h < 60)) return undefined; // icons, spacers, trackers
    this.seenImages.add(src);
    const alt = squash(el.getAttribute("alt") || "").trim();
    return /** @type {Block} */ ({ t: "img", src, ...(alt ? { alt } : {}) });
  }

  /**
   * A paragraph-like element becomes images + a text block.
   * @param {Element} el
   * @param {"p" | "quote"} type
   */
  paragraph(el, type = "p") {
    /** @type {Block[]} */
    const images = [];
    const segs = Builder.trim(this.inline(el, {}, [], images));
    for (const img of images) this.push(img);
    if (segs.length) this.push({ t: type, c: segs });
  }

  /** @param {Element} el */
  list(el) {
    const items = [];
    for (const li of el.children) {
      if (li.tagName.toLowerCase() !== "li") continue;
      /** @type {Block[]} */
      const images = [];
      const segs = Builder.trim(this.inline(li, {}, [], images));
      for (const img of images) this.push(img);
      if (segs.length) items.push(segs);
    }
    if (items.length)
      this.push({ t: el.tagName.toLowerCase() === "ol" ? "ol" : "ul", items });
  }

  /** @param {Element} el */
  figure(el) {
    const imgEl = el.querySelector("img");
    const img = imgEl && this.image(imgEl);
    const capEl = el.querySelector("figcaption");
    const cap = capEl ? squash(capEl.textContent || "").trim() : "";
    if (img) {
      if (cap) img.cap = cap.slice(0, 500);
      this.push(img);
    } else if (cap) {
      this.push({ t: "p", c: [{ x: cap, i: true }] });
    }
  }

  /**
   * Walk a container.
   * @param {Element} root
   */
  walk(root) {
    /** @type {Seg[]} */
    let loose = [];
    /** @type {Block[]} */
    let looseImages = [];
    const flush = () => {
      const segs = Builder.trim(loose);
      for (const img of looseImages) this.push(img);
      if (segs.length) this.push({ t: "p", c: segs });
      loose = [];
      looseImages = [];
    };

    for (const child of root.childNodes) {
      if (this.full()) break;
      if (child.nodeType === 3) {
        if ((child.textContent || "").trim()) {
          this.inline({ childNodes: [child] }, {}, loose, looseImages);
        }
        continue;
      }
      if (child.nodeType !== 1) continue;
      const el = /** @type {Element} */ (child);
      const tag = el.tagName.toLowerCase();

      if (["a", "span", "strong", "b", "em", "i", "cite", "small", "sup", "sub", "code", "mark", "u", "time", "abbr"].includes(tag)) {
        this.inline({ childNodes: [el] }, {}, loose, looseImages);
        continue;
      }
      if (tag === "br") {
        loose.push({ x: "\n" });
        continue;
      }
      flush();

      if (tag === "p") this.paragraph(el);
      else if (/^h[1-6]$/.test(tag)) {
        const level = Math.min(4, Math.max(2, Number(tag[1])));
        const segs = Builder.trim(this.inline(el, {}, [], []));
        if (segs.length)
          this.push({ t: "h", l: /** @type {2|3|4} */ (level), c: segs.map(({ x }) => ({ x })) });
      } else if (tag === "ul" || tag === "ol") this.list(el);
      else if (tag === "blockquote") {
        if (el.querySelector("p, div")) {
          for (const p of el.querySelectorAll("p")) this.paragraph(p, "quote");
        } else this.paragraph(el, "quote");
      } else if (tag === "figure" || tag === "picture") this.figure(el);
      else if (tag === "img") {
        const img = this.image(el);
        if (img) this.push(img);
      } else if (tag === "pre") {
        const x = (el.textContent || "").slice(0, 5000);
        if (x.trim()) this.push({ t: "pre", x });
      } else if (tag === "table") {
        for (const row of el.querySelectorAll("tr")) {
          const cells = [...row.children].map((c) => squash(c.textContent || "").trim()).filter(Boolean);
          if (cells.length) this.push({ t: "p", c: [{ x: cells.join(" · ") }] });
        }
      } else if (["hr", "script", "style", "noscript", "iframe", "svg", "form", "button", "video", "audio", "object", "embed", "aside", "nav", "footer"].includes(tag)) {
        // skip
      } else {
        this.walk(el);
      }
    }
    flush();
  }
}

/**
 * Plain text length of the blocks.
 * @param {Block[]} blocks
 */
function textLength(blocks) {
  let n = 0;
  for (const b of blocks) {
    if ("c" in b) for (const s of b.c) n += s.x.length;
    else if (b.t === "ul" || b.t === "ol")
      for (const item of b.items) for (const s of item) n += s.x.length;
    else if (b.t === "pre") n += b.x.length;
  }
  return n;
}

/**
 * Read a meta tag.
 * @param {Document} doc
 * @param {string[]} names
 */
function meta(doc, names) {
  for (const name of names) {
    const el =
      doc.querySelector(`meta[property="${name}"]`) ||
      doc.querySelector(`meta[name="${name}"]`);
    const v = el?.getAttribute("content");
    if (v && v.trim()) return squash(v).trim();
  }
  return undefined;
}

/**
 * @param {string} html
 * @param {string} url final URL of the page
 */
export function extractArticle(html, url) {
  const dom = new JSDOM(html, { url, virtualConsole: quietConsole });
  const doc = dom.window.document;

  const siteName = meta(doc, ["og:site_name", "application-name"]);
  const leadImage = absolute(meta(doc, ["og:image", "twitter:image", "twitter:image:src"]), url);
  const published = meta(doc, ["article:published_time", "og:published_time", "date", "pubdate", "parsely-pub-date"]);
  const description = meta(doc, ["og:description", "description", "twitter:description"]);
  const metaTitle = meta(doc, ["og:title", "twitter:title"]);

  const article = new Readability(doc, { charThreshold: 300, keepClasses: false }).parse();
  if (!article || !article.content) {
    return {
      ok: false,
      reason: "not_article",
      message: "This page doesn't look like an article.",
      url,
      title: metaTitle || doc.title || undefined,
      siteName,
      excerpt: description,
      image: leadImage,
    };
  }

  const contentDom = new JSDOM(`<body>${article.content}</body>`, { url, virtualConsole: quietConsole });
  const builder = new Builder(url);
  builder.walk(contentDom.window.document.body);
  const blocks = builder.blocks;

  // Lead image: if the article doesn't open with an image, show the share image.
  const firstImg = blocks.findIndex((b) => b.t === "img");
  const image =
    leadImage && !builder.seenImages.has(leadImage) && (firstImg === -1 || firstImg > 2)
      ? leadImage
      : undefined;

  const chars = textLength(blocks);
  if (chars < 140) {
    return {
      ok: false,
      reason: "not_article",
      message: "This page doesn't look like an article.",
      url,
      title: metaTitle || article.title || doc.title || undefined,
      siteName,
      excerpt: description,
      image: leadImage,
    };
  }
  const words = Math.round(chars / 5.7);

  return {
    ok: true,
    url,
    title: squash(article.title || metaTitle || doc.title || "").trim() || undefined,
    byline: article.byline ? squash(article.byline).trim().slice(0, 200) : undefined,
    siteName: siteName || article.siteName || undefined,
    published: article.publishedTime || published || undefined,
    excerpt: article.excerpt ? squash(article.excerpt).trim().slice(0, 500) : description,
    lang: article.lang || doc.documentElement.lang || undefined,
    dir: article.dir === "rtl" ? "rtl" : undefined,
    image,
    minutes: Math.max(1, Math.round(words / 230)),
    partial: chars < SHORT_TEXT,
    truncated: builder.full(),
    blocks,
  };
}
