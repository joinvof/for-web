// Link detection for VOF Guard. Members without the Verified role cannot
// post links, which is how most scam sites and fake "support" pages spread.

const LINK_RE = new RegExp(
  [
    String.raw`[a-z][a-z0-9+.-]*:\/\/`, // any scheme://
    String.raw`\bwww\.`,
    String.raw`\b(?:t|wa)\.me\/`,
    // name.tld with any 2+ letter ending (.coffee, .xyz, .money ...), plus
    // spelled-out dots like "site(dot)com" or "site[.]com"
    String.raw`\b[a-z0-9-]+(?:\.[a-z0-9-]+)*(?:\.|\[\.\]|\(\.\)|\s?\(dot\)\s?|\s?\[dot\]\s?)(?:[a-z]{2,24})\b`,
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
