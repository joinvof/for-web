// Link detection for VOF Guard. Members without the Verified role cannot
// post links, which is how most scam sites and fake "support" pages spread.

const TLDS = [
  "com",
  "net",
  "org",
  "io",
  "co",
  "me",
  "ly",
  "gg",
  "xyz",
  "app",
  "link",
  "info",
  "biz",
  "us",
  "uk",
  "ca",
  "ru",
  "cn",
  "top",
  "site",
  "online",
  "club",
  "vip",
  "pro",
  "live",
  "shop",
  "store",
  "cc",
  "to",
  "tv",
  "sh",
  "tk",
  "ml",
  "ga",
  "cf",
  "gq",
  "finance",
  "exchange",
  "money",
  "cash",
  "wallet",
  "trade",
  "crypto",
  "bit",
  "ai",
  "dev",
  "page",
  "website",
  "icu",
  "lol",
  "fun",
  "work",
  "space",
  "tech",
  "network",
  "world",
  "in",
  "de",
  "fr",
  "eu",
  "ws",
  "su",
].join("|");

const LINK_RE = new RegExp(
  [
    String.raw`[a-z][a-z0-9+.-]*:\/\/`, // any scheme://
    String.raw`\bwww\.`,
    String.raw`\b(?:t|wa)\.me\/`,
    String.raw`\b[a-z0-9-]+(?:\.[a-z0-9-]+)*(?:\.|\[\.\]|\(\.\)|\s?\(dot\)\s?|\s?\[dot\]\s?)(?:${TLDS})\b`,
  ].join("|"),
  "i",
);

/**
 * @param {string[]} allowedDomains domains anyone may link to, e.g. joinvof.com
 */
export function makeLinkChecker(allowedDomains = []) {
  const allowed = allowedDomains
    .map((d) => d.trim().toLowerCase())
    .filter(Boolean)
    .map(
      (d) =>
        new RegExp(
          String.raw`(?:https?:\/\/)?(?:[a-z0-9-]+\.)*` +
            d.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") +
            String.raw`(?:[\/?#][^\s<>()]*)?`,
          "gi",
        ),
    );

  /**
   * @param {unknown} content
   * @returns {boolean} true if the text holds a link we don't allow
   */
  return function hasLink(content) {
    if (typeof content !== "string" || !content) return false;
    let text = content;
    for (const re of allowed) text = text.replace(re, " ");
    return LINK_RE.test(text);
  };
}
