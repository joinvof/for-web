// Turns an email written by the chat server into the VOF version of it.
import { EMAILS, render } from "./templates.mjs";

/** The chat server HTML-escapes values even in its plain text emails */
const unescape = (text) =>
  text
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) =>
      String.fromCodePoint(parseInt(hex, 16)),
    )
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)))
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&");

/**
 * Work out which email this is. The link is the reliable signal; the reset
 * and "you already have an account" emails share one link and one wording.
 */
function kindOf(subject, url) {
  const path = url ? new URL(url).pathname : "";
  if (path.startsWith("/login/verify/")) return "verify";
  if (path.startsWith("/login/reset/")) return "reset";
  if (path.startsWith("/delete/")) return "deletion";
  if (/suspen/i.test(subject)) return "suspension";
  return "other";
}

/** Drop the footer and any other line that names the upstream project */
const withoutUpstream = (text) =>
  text
    .split(/\n\s*\n/)
    .filter((block) => !/stoat|revolt/i.test(block))
    .join("\n\n")
    .trim();

/**
 * @param mail { subject, text } as sent by the chat server
 * @param to Recipient address
 * @param appUrl Address of the web app, e.g. https://chat.joinvof.com
 * @returns { kind, subject, text, html }
 */
export function rebrand({ subject = "", text = "" }, to, appUrl) {
  const body = unescape(text.replace(/\r\n/g, "\n"));
  const url = body.match(/Please navigate to:\s*(https?:\/\/\S+)/)?.[1];
  const kind = kindOf(subject, url);

  if (kind === "suspension") {
    const reason = body
      .match(/one or more reasons:\s*\n([\s\S]*?)(?:\n\s*\n|$)/)?.[1]
      ?.trim();
    return { kind, ...render(EMAILS.suspension, { to, reason, appUrl }) };
  }

  if (kind === "other") {
    // A new kind of email after a server update: keep its words, not its brand
    const title = subject.replace(/\b(stoat|revolt)\b/gi, "VOF") || "VOF";
    const words = withoutUpstream(body) || title;
    const mail = { subject: title, heading: title, lines: words.split("\n\n") };
    return { kind, ...render(mail, { to, appUrl }) };
  }

  return { kind, ...render(EMAILS[kind], { to, url, appUrl }) };
}
