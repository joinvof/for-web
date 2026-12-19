// VOF Reader: instant read for news links.
//
//   GET /vof-reader/article?url=<link>   header x-session-token: <member session>
//   GET /vof-reader/health
//
// Only signed-in VOF members can use it (the token is checked against the
// Stoat API), each member has a rate limit, and articles are kept in memory
// for a short time so a link posted to 5,000 people is fetched once.
// Nothing is written to disk.

import crypto from "node:crypto";
import http from "node:http";

import { extractArticle } from "./extract.mjs";
import { FetchError, checkUrl, fetchPage } from "./fetch.mjs";

const PORT = Number(process.env.PORT || 8080);
const API_URL = (process.env.API_URL || "http://api:14702").replace(/\/$/, "");
const PREFIX = (process.env.PATH_PREFIX || "/vof-reader").replace(/\/$/, "");
const CACHE_MINUTES = Number(process.env.CACHE_MINUTES || 30);
const CACHE_MAX = Number(process.env.CACHE_MAX || 400);
const PER_MINUTE = Number(process.env.RATE_PER_MINUTE || 30);
const PER_HOUR = Number(process.env.RATE_PER_HOUR || 300);
const MAX_CONCURRENT = Number(process.env.MAX_CONCURRENT || 6);
// Optional: comma-separated hostnames to never open (e.g. sites that asked us not to)
const DENY_HOSTS = (process.env.DENY_HOSTS || "")
  .split(",")
  .map((s) => s.trim().toLowerCase())
  .filter(Boolean);

const log = (...args) => console.log(new Date().toISOString(), ...args);

// --- Member check -------------------------------------------------------------

/** @type {Map<string, { user: string | null, until: number }>} */
const sessions = new Map();

/**
 * Who owns this session token, or null.
 * @param {string} token
 */
async function memberFor(token) {
  if (!token || token.length > 200) return null;
  const key = crypto.createHash("sha256").update(token).digest("hex");
  const now = Date.now();
  const hit = sessions.get(key);
  if (hit && hit.until > now) return hit.user;

  let user = null;
  let ttl = 60_000;
  try {
    const res = await fetch(`${API_URL}/users/@me`, {
      headers: { "x-session-token": token },
      signal: AbortSignal.timeout(5000),
    });
    if (res.ok) {
      const me = await res.json();
      user = me?._id ?? null;
      ttl = 10 * 60_000;
    } else if (res.status >= 500) {
      throw new Error(`API ${res.status}`);
    }
  } catch (err) {
    log("auth check failed:", err.message);
    throw new FetchError("unavailable", "Instant read is busy. Try again in a moment.");
  }
  if (sessions.size > 5000) sessions.clear();
  sessions.set(key, { user, until: now + ttl });
  return user;
}

// --- Rate limits ---------------------------------------------------------------

/** @type {Map<string, number[]>} */
const hits = new Map();

/** @param {string} user */
function allowed(user) {
  const now = Date.now();
  const list = (hits.get(user) || []).filter((t) => now - t < 3600_000);
  const lastMinute = list.filter((t) => now - t < 60_000).length;
  if (lastMinute >= PER_MINUTE || list.length >= PER_HOUR) {
    hits.set(user, list);
    return false;
  }
  list.push(now);
  hits.set(user, list);
  return true;
}

setInterval(() => {
  const now = Date.now();
  for (const [user, list] of hits) {
    if (!list.some((t) => now - t < 3600_000)) hits.delete(user);
  }
}, 10 * 60_000).unref();

// --- Cache ---------------------------------------------------------------------

/** @type {Map<string, { at: number, ttl: number, data: object }>} */
const cache = new Map();
/** @type {Map<string, Promise<object>>} */
const inflight = new Map();
let running = 0;

/** @param {string} key */
function cached(key) {
  const hit = cache.get(key);
  if (!hit) return undefined;
  if (Date.now() - hit.at > hit.ttl) {
    cache.delete(key);
    return undefined;
  }
  // refresh LRU position
  cache.delete(key);
  cache.set(key, hit);
  return hit.data;
}

function remember(key, data, ttl) {
  cache.set(key, { at: Date.now(), ttl, data });
  while (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value);
}

/**
 * Fetch and extract, shared between concurrent requests for the same link.
 * @param {URL} url
 */
async function read(url) {
  const key = url.toString();
  const hit = cached(key);
  if (hit) return hit;
  const pending = inflight.get(key);
  if (pending) return pending;

  if (running >= MAX_CONCURRENT)
    throw new FetchError("unavailable", "Instant read is busy. Try again in a moment.");

  const job = (async () => {
    running++;
    const started = Date.now();
    try {
      const page = await fetchPage(key);
      const article = extractArticle(page.html, page.url);
      remember(key, article, CACHE_MINUTES * 60_000);
      log("read", url.hostname, article.ok ? "ok" : article.reason, `${Date.now() - started}ms`);
      return article;
    } catch (err) {
      if (err instanceof FetchError) {
        const failure = { ok: false, reason: err.reason, message: err.message, url: key };
        // don't hammer a site that refused us; retry sooner for timeouts
        remember(key, failure, (err.reason === "timeout" || err.reason === "unreachable" ? 2 : 10) * 60_000);
        log("read", url.hostname, err.reason, err.status ?? "", `${Date.now() - started}ms`);
        return failure;
      }
      log("read", url.hostname, "error", err?.stack || err);
      return { ok: false, reason: "error", message: "Couldn't open this article.", url: key };
    } finally {
      running--;
      inflight.delete(key);
    }
  })();
  inflight.set(key, job);
  return job;
}

// --- HTTP ----------------------------------------------------------------------

function send(res, status, body, extra = {}) {
  const json = JSON.stringify(body);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "content-length": Buffer.byteLength(json),
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",
    "cache-control": "private, no-store",
    ...extra,
  });
  res.end(json);
}

const server = http.createServer(async (req, res) => {
  try {
    const u = new URL(req.url || "/", "http://reader");
    let path = u.pathname;
    if (path.startsWith(PREFIX)) path = path.slice(PREFIX.length) || "/";

    if (path === "/health") {
      return send(res, 200, { ok: true, cached: cache.size, running });
    }
    if (path !== "/article") return send(res, 404, { ok: false, reason: "not_found" });
    if (req.method !== "GET") return send(res, 405, { ok: false, reason: "method" });

    const token = String(req.headers["x-session-token"] || "");
    const user = await memberFor(token);
    if (!user)
      return send(res, 401, { ok: false, reason: "signed_out", message: "Sign in to VOF to use instant read." });

    let url;
    try {
      url = checkUrl(u.searchParams.get("url") || "");
    } catch (err) {
      return send(res, 400, { ok: false, reason: "bad_url", message: err.message });
    }
    const host = url.hostname.toLowerCase();
    if (DENY_HOSTS.some((d) => host === d || host.endsWith(`.${d}`))) {
      return send(res, 200, { ok: false, reason: "blocked", message: "This site isn't available in instant read.", url: url.toString() });
    }

    if (!cached(url.toString()) && !inflight.has(url.toString()) && !allowed(user)) {
      return send(res, 429, { ok: false, reason: "rate_limited", message: "You're opening articles very fast. Wait a minute and try again." });
    }

    const article = await read(url);
    return send(res, 200, article);
  } catch (err) {
    if (err instanceof FetchError)
      return send(res, 503, { ok: false, reason: err.reason, message: err.message });
    log("error", err?.stack || err);
    return send(res, 500, { ok: false, reason: "error", message: "Couldn't open this article." });
  }
});

server.requestTimeout = 30_000;
server.listen(PORT, () => log(`vof-reader listening on :${PORT} (API ${API_URL})`));
