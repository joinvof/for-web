// Fetch a web page safely on behalf of a member.
//
// Guards against SSRF (someone using the reader to reach our own droplet or
// cloud metadata): only http/https on ports 80/443, no credentials in the URL,
// every DNS answer must be a public address, and the socket connects to the
// exact address we checked (no DNS-rebinding gap). Redirects are followed by
// hand so each hop goes through the same checks. Size and time are capped.

import dns from "node:dns";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import zlib from "node:zlib";

export const MAX_BYTES = Number(process.env.MAX_BYTES || 5 * 1024 * 1024);
export const TIMEOUT_MS = Number(process.env.FETCH_TIMEOUT_MS || 10_000);
const MAX_REDIRECTS = 5;

// A normal browser identity. Many news sites refuse unknown clients outright.
const USER_AGENT =
  process.env.READER_USER_AGENT ||
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

export class FetchError extends Error {
  /**
   * @param {string} reason short machine code: bad_url, blocked, not_found, timeout, too_large, not_html, unreachable, upstream
   * @param {string} message
   * @param {number} [status] upstream HTTP status
   */
  constructor(reason, message, status) {
    super(message);
    this.reason = reason;
    this.status = status;
  }
}

const blocked = new net.BlockList();
for (const [addr, prefix] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.88.99.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
]) {
  blocked.addSubnet(addr, prefix, "ipv4");
}
for (const [addr, prefix] of [
  ["::", 128],
  ["::1", 128],
  ["64:ff9b::", 96],
  ["64:ff9b:1::", 48],
  ["100::", 64],
  ["2001::", 32],
  ["2001:db8::", 32],
  ["2002::", 16],
  ["fc00::", 7],
  ["fe80::", 10],
  ["fec0::", 10],
  ["ff00::", 8],
]) {
  blocked.addSubnet(addr, prefix, "ipv6");
}

/**
 * Whether an IP address is one we must never connect to.
 * @param {string} ip
 */
export function isPrivateAddress(ip) {
  const family = net.isIP(ip);
  if (family === 4) return blocked.check(ip, "ipv4");
  if (family === 6) {
    const lower = ip.toLowerCase();
    // IPv4-mapped (::ffff:1.2.3.4) and IPv4-compatible forms: check the IPv4 part
    const mapped = lower.match(/^::(?:ffff:(?:0:)?)?(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return blocked.check(mapped[1], "ipv4");
    const hexMapped = lower.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
    if (hexMapped) {
      const hi = parseInt(hexMapped[1], 16);
      const lo = parseInt(hexMapped[2], 16);
      return blocked.check(
        `${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`,
        "ipv4",
      );
    }
    return blocked.check(ip, "ipv6");
  }
  return true;
}

/**
 * Check a URL before we touch the network.
 * @param {string | URL} input
 * @returns {URL}
 */
export function checkUrl(input) {
  let url;
  try {
    url = new URL(String(input));
  } catch {
    throw new FetchError("bad_url", "That isn't a valid link.");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:")
    throw new FetchError("bad_url", "Only web links can be opened.");
  if (url.username || url.password)
    throw new FetchError("bad_url", "Links with a login in them can't be opened.");
  if (url.port && url.port !== "80" && url.port !== "443")
    throw new FetchError("bad_url", "Only standard web ports can be opened.");

  const host = url.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (
    !host ||
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host.endsWith(".lan") ||
    host.endsWith(".home.arpa") ||
    // single-label names (e.g. docker service names like "api" or "database")
    (!net.isIP(host) && !host.includes("."))
  ) {
    throw new FetchError("bad_url", "That address can't be opened.");
  }
  if (net.isIP(host) && isPrivateAddress(host))
    throw new FetchError("bad_url", "That address can't be opened.");

  url.hash = "";
  return url;
}

/**
 * dns.lookup replacement that refuses private answers. Used as the socket's
 * lookup, so the address we check is the address we connect to.
 */
function safeLookup(hostname, options, callback) {
  if (typeof options === "function") {
    callback = options;
    options = {};
  }
  dns.lookup(hostname, { all: true, verbatim: true }, (err, addresses) => {
    if (err) return callback(err);
    if (!addresses.length)
      return callback(new FetchError("unreachable", "Site not found."));
    if (addresses.some((a) => isPrivateAddress(a.address))) {
      return callback(
        new FetchError("bad_url", "That address can't be opened."),
      );
    }
    if (options && options.all) return callback(null, addresses);
    const first = addresses[0];
    callback(null, first.address, first.family);
  });
}

/**
 * Pick the charset from the header or the first bytes of the page.
 * @param {string} contentType
 * @param {Buffer} body
 */
export function detectCharset(contentType, body) {
  const fromHeader = /charset=["']?([\w-]+)/i.exec(contentType || "");
  if (fromHeader) return fromHeader[1].toLowerCase();
  const head = body.subarray(0, 4096).toString("latin1");
  const meta =
    /<meta[^>]+charset=["']?\s*([\w-]+)/i.exec(head) ||
    /<meta[^>]+content=["'][^"']*charset=([\w-]+)/i.exec(head);
  return meta ? meta[1].toLowerCase() : "utf-8";
}

function decode(body, charset) {
  try {
    return new TextDecoder(charset).decode(body);
  } catch {
    return new TextDecoder("utf-8").decode(body);
  }
}

function decompress(res) {
  const enc = String(res.headers["content-encoding"] || "").toLowerCase();
  if (enc === "gzip" || enc === "x-gzip") return res.pipe(zlib.createGunzip());
  if (enc === "deflate") return res.pipe(zlib.createInflate());
  if (enc === "br") return res.pipe(zlib.createBrotliDecompress());
  return res;
}

/**
 * One request, no redirects followed.
 * @param {URL} url
 * @param {AbortSignal} signal
 */
function requestOnce(url, signal) {
  return new Promise((resolve, reject) => {
    const lib = url.protocol === "https:" ? https : http;
    const req = lib.request(
      url,
      {
        method: "GET",
        lookup: safeLookup,
        signal,
        headers: {
          "user-agent": USER_AGENT,
          accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.5",
          "accept-language": "en-US,en;q=0.9",
          "accept-encoding": "gzip, deflate, br",
        },
      },
      (res) => {
        const status = res.statusCode || 0;
        if (status >= 300 && status < 400 && res.headers.location) {
          res.resume();
          return resolve({ redirect: res.headers.location, status });
        }
        if (status === 401 || status === 403 || status === 429 || status === 451) {
          res.resume();
          return reject(
            new FetchError("blocked", "This site doesn't allow instant read.", status),
          );
        }
        if (status === 404 || status === 410) {
          res.resume();
          return reject(new FetchError("not_found", "The article wasn't found.", status));
        }
        if (status < 200 || status >= 300) {
          res.resume();
          return reject(new FetchError("upstream", `The site answered ${status}.`, status));
        }
        const type = String(res.headers["content-type"] || "");
        if (type && !/html|xml/i.test(type)) {
          res.resume();
          return reject(new FetchError("not_html", "This link isn't an article page."));
        }
        const declared = Number(res.headers["content-length"] || 0);
        if (declared > MAX_BYTES) {
          res.resume();
          return reject(new FetchError("too_large", "This page is too big to open here."));
        }

        const stream = decompress(res);
        const chunks = [];
        let size = 0;
        stream.on("data", (chunk) => {
          size += chunk.length;
          if (size > MAX_BYTES) {
            stream.destroy();
            res.destroy();
            reject(new FetchError("too_large", "This page is too big to open here."));
            return;
          }
          chunks.push(chunk);
        });
        stream.on("error", (err) =>
          reject(new FetchError("upstream", `Couldn't read the page (${err.code || err.message}).`)),
        );
        stream.on("end", () => {
          const body = Buffer.concat(chunks);
          resolve({ status, body, contentType: type });
        });
      },
    );
    req.on("error", (err) => {
      if (err instanceof FetchError) return reject(err);
      if (err.name === "AbortError")
        return reject(new FetchError("timeout", "The site took too long to answer."));
      reject(new FetchError("unreachable", `Couldn't reach the site (${err.code || err.message}).`));
    });
    req.end();
  });
}

/**
 * Fetch a page, following up to 5 redirects with every hop re-checked.
 * @param {string} input
 * @returns {Promise<{ url: string, html: string }>}
 */
export async function fetchPage(input) {
  let url = checkUrl(input);
  const signal = AbortSignal.timeout(TIMEOUT_MS);
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const res = await requestOnce(url, signal);
    if (res.redirect) {
      url = checkUrl(new URL(res.redirect, url));
      continue;
    }
    const charset = detectCharset(res.contentType, res.body);
    return { url: url.toString(), html: decode(res.body, charset) };
  }
  throw new FetchError("upstream", "Too many redirects.");
}
