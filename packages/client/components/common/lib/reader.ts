/**
 * VOF instant read: which links open in the in-app reader popup.
 *
 * Links posted by bots (Daily Links, MarkZ Intel and friends) and titles of
 * link preview cards open the reader. Plain links typed by members keep the
 * normal "External links can be dangerous" warning.
 */

/** Where the reader service lives (same origin, behind Caddy) */
export const READER_PATH = "/vof-reader/article";

/** Sites the reader can't help with: video, social, chat and app stores */
const SKIP_HOSTS = [
  "youtube.com",
  "youtu.be",
  "rumble.com",
  "vimeo.com",
  "twitch.tv",
  "kick.com",
  "x.com",
  "twitter.com",
  "t.co",
  "t.me",
  "telegram.me",
  "facebook.com",
  "fb.watch",
  "instagram.com",
  "tiktok.com",
  "truthsocial.com",
  "spotify.com",
  "apple.com",
  "play.google.com",
  "discord.gg",
  "discord.com",
  "tenor.com",
  "giphy.com",
  "gifbox.me",
  "imgur.com",
  "docs.google.com",
  "drive.google.com",
  "joinvof.com",
];

const SKIP_EXTENSIONS =
  /\.(pdf|jpe?g|png|gif|webp|avif|svg|mp4|webm|mov|mp3|m4a|wav|zip|rar|7z|exe|dmg|apk|docx?|xlsx?|pptx?)$/i;

/**
 * Whether a link could be an article the reader can open
 * @param url Link
 */
export function isReadableLink(url: URL) {
  if (url.protocol !== "http:" && url.protocol !== "https:") return false;
  if (url.pathname === "/" || url.pathname === "") return false; // home pages
  if (SKIP_EXTENSIONS.test(url.pathname)) return false;
  const host = url.hostname.toLowerCase();
  return !SKIP_HOSTS.some((h) => host === h || host.endsWith(`.${h}`));
}

/**
 * Minimal shape of the message the link lives in
 */
interface MessageLike {
  author?: { bot?: unknown } | null;
  webhook?: unknown;
  embeds?: ReadonlyArray<{ type?: string; url?: string }> | null;
}

/**
 * Whether clicking this link should open the reader popup
 * @param url Link
 * @param message Message it was posted in, if any
 */
export function shouldOpenReader(url: URL, message?: MessageLike) {
  if (!message || !isReadableLink(url)) return false;
  if (message.author?.bot || message.webhook) return true;
  const href = url.toString();
  return !!message.embeds?.some(
    (embed) =>
      embed.type === "Website" &&
      !!embed.url &&
      (embed.url === href || safeHref(embed.url) === href),
  );
}

function safeHref(value: string) {
  try {
    return new URL(value).toString();
  } catch {
    return value;
  }
}

/**
 * Search link for the same story from other (often free) outlets
 * @param title Headline
 */
export function otherSourcesUrl(title: string) {
  return `https://news.google.com/search?q=${encodeURIComponent(title)}`;
}

/**
 * Inline text piece of an article
 */
export interface ReaderSegment {
  x: string;
  h?: string;
  b?: true;
  i?: true;
}

/**
 * Block of an article, as the reader service returns it
 */
export type ReaderBlock =
  | { t: "p" | "quote"; c: ReaderSegment[] }
  | { t: "h"; l: 2 | 3 | 4; c: ReaderSegment[] }
  | { t: "ul" | "ol"; items: ReaderSegment[][] }
  | { t: "img"; src: string; alt?: string; cap?: string }
  | { t: "pre"; x: string };

/**
 * Reader service answer
 */
export type ReaderResult =
  | {
      ok: true;
      url: string;
      title?: string;
      byline?: string;
      siteName?: string;
      published?: string;
      excerpt?: string;
      lang?: string;
      dir?: "rtl";
      image?: string;
      minutes: number;
      partial: boolean;
      truncated: boolean;
      blocks: ReaderBlock[];
    }
  | {
      ok: false;
      reason: string;
      message?: string;
      url?: string;
      title?: string;
      siteName?: string;
      excerpt?: string;
      image?: string;
    };

/**
 * Ask the reader service for an article
 * @param url Article link
 * @param auth Authentication header of the signed-in member
 */
export async function fetchArticle(
  url: string,
  auth: [string, string],
): Promise<ReaderResult> {
  try {
    const res = await fetch(`${READER_PATH}?url=${encodeURIComponent(url)}`, {
      headers: { [auth[0]]: auth[1] },
      credentials: "omit",
    });
    const type = res.headers.get("content-type") || "";
    if (!type.includes("json")) {
      return {
        ok: false,
        reason: "unavailable",
        message: "Instant read isn't available right now.",
      };
    }
    return (await res.json()) as ReaderResult;
  } catch {
    return {
      ok: false,
      reason: "unavailable",
      message: "Instant read isn't available right now.",
    };
  }
}
