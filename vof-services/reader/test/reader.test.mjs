import assert from "node:assert/strict";
import dns from "node:dns";
import { test } from "node:test";

import { extractArticle } from "../extract.mjs";
import { checkUrl, detectCharset, fetchPage, isPrivateAddress } from "../fetch.mjs";

test("private and special addresses are refused", () => {
  for (const ip of ["127.0.0.1", "10.1.2.3", "172.18.0.5", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "::1", "fd00::1", "fe80::1", "::ffff:127.0.0.1", "::ffff:7f00:1", "::ffff:a9fe:a9fe"]) {
    assert.equal(isPrivateAddress(ip), true, ip);
  }
  for (const ip of ["151.101.0.81", "8.8.8.8", "2a04:4e42::81"]) {
    assert.equal(isPrivateAddress(ip), false, ip);
  }
});

test("bad links are refused before any network use", () => {
  for (const u of ["ftp://example.com/x", "http://localhost/", "http://api:14702/users/@me", "http://database/", "http://127.0.0.1/", "http://[::1]/", "http://user:pw@example.com/", "http://example.com:8080/", "http://169.254.169.254/latest/meta-data", "javascript:alert(1)", "http://foo.internal/"]) {
    assert.throws(() => checkUrl(u), { reason: "bad_url" }, u);
  }
  assert.equal(checkUrl("https://www.bbc.co.uk/news/x#frag").toString(), "https://www.bbc.co.uk/news/x");
});

test("a hostname that resolves to a private address is refused", async () => {
  const original = dns.lookup;
  dns.lookup = (host, opts, cb) => cb(null, [{ address: "127.0.0.1", family: 4 }]);
  try {
    await assert.rejects(fetchPage("http://sneaky.example.com/"), (e) => e.reason === "bad_url");
    dns.lookup = (host, opts, cb) => cb(null, [{ address: "93.184.215.14", family: 4 }, { address: "10.0.0.5", family: 4 }]);
    await assert.rejects(fetchPage("http://mixed.example.com/"), (e) => e.reason === "bad_url");
  } finally {
    dns.lookup = original;
  }
});

test("charset detection", () => {
  assert.equal(detectCharset("text/html; charset=ISO-8859-1", Buffer.from("")), "iso-8859-1");
  assert.equal(detectCharset("text/html", Buffer.from('<meta charset="windows-1252">')), "windows-1252");
  assert.equal(detectCharset("", Buffer.from("<html>")), "utf-8");
});

const para = (n) => `<p>Paragraph ${n}: The interest rate set by the Bank of England affects mortgage, loan and savings rates for millions of people across the UK, and analysts are watching closely.</p>`;

test("article becomes safe JSON blocks", () => {
  const html = `<html lang="en"><head><title>Rates | BBC</title>
    <meta property="og:site_name" content="BBC News"><meta property="og:image" content="/img/lead.jpg">
    <script>alert(1)</script></head><body><nav>Menu stuff</nav><article>
    <h1>What's happening to UK interest rates?</h1><p class="byline">By Kevin Peachey</p>
    ${para(1)}
    <p>Read <a href="/news/other">more here</a> and <a href="javascript:alert(1)">not this</a> <strong>bold</strong> <img src="x" onerror="alert(1)" width="10"></p>
    <h2>What next?</h2>${para(2)}
    <figure><img src="https://ichef.bbci.co.uk/a.jpg" alt="Bank"><figcaption>The Bank of England</figcaption></figure>
    <ul><li>One thing</li><li>Another <em>thing</em></li></ul>
    <blockquote>A quote from someone important</blockquote>
    <iframe src="https://evil.example"></iframe>${para(3)}${para(4)}${para(5)}
    </article><footer>Copyright</footer></body></html>`;
  const a = extractArticle(html, "https://www.bbc.co.uk/news/articles/abc");
  assert.equal(a.ok, true);
  assert.equal(a.siteName, "BBC News");
  assert.equal(a.image, "https://www.bbc.co.uk/img/lead.jpg");
  const json = JSON.stringify(a);
  assert.ok(!json.includes("javascript:"));
  assert.ok(!json.includes("alert"));
  assert.ok(!json.includes("evil.example"));
  assert.ok(!json.includes("<"), "no HTML in output");
  const link = a.blocks.flatMap((b) => b.c || []).find((s) => s.h);
  assert.equal(link.h, "https://www.bbc.co.uk/news/other");
  assert.ok(a.blocks.some((b) => b.t === "h" && b.c[0].x === "What next?"));
  assert.ok(a.blocks.some((b) => b.t === "img" && b.cap === "The Bank of England"));
  assert.ok(a.blocks.some((b) => b.t === "ul" && b.items.length === 2));
  assert.ok(a.blocks.some((b) => b.t === "quote"));
  assert.ok(a.minutes >= 1);
});

test("non-article page reports not_article with metadata", () => {
  const a = extractArticle(`<html><head><meta property="og:title" content="Home"></head><body><a href="/">x</a></body></html>`, "https://example.com/");
  assert.equal(a.ok, false);
  assert.equal(a.reason, "not_article");
  assert.equal(a.title, "Home");
});
