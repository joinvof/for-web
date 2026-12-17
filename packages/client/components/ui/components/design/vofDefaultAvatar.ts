/**
 * VOF: per-member default avatars.
 *
 * The API serves the same generic image to every member without a photo.
 * We replace it in the client with a person silhouette on a colour picked
 * from the member's ID, so members are easier to tell apart. The palette
 * avoids gold and red so a default avatar never looks like staff or
 * Verified styling.
 */

const PALETTE = [
  "#3B6FD8",
  "#2F8F83",
  "#4E9A4A",
  "#7A5BC7",
  "#B5578E",
  "#C76B3A",
  "#3A8EB8",
  "#5E7FA8",
  "#8A6E4B",
  "#55707F",
  "#6A4FA0",
  "#2E7D6B",
];

const DEFAULT_AVATAR = /\/users\/([0-9A-Za-z]{26})\/default_avatar(?:\?.*)?$/;

const cache = new Map<string, string>();

/**
 * Stable 32-bit hash of a string (FNV-1a with a final mix)
 */
function hash(input: string) {
  let x = 2166136261;
  for (let i = 0; i < input.length; i++) {
    x ^= input.charCodeAt(i);
    x = Math.imul(x, 16777619) >>> 0;
  }
  x ^= x >>> 15;
  x = Math.imul(x, 2246822519) >>> 0;
  x ^= x >>> 13;
  return x >>> 0;
}

/**
 * Build the avatar image for a user ID
 */
export function vofAvatarForId(id: string) {
  let uri = cache.get(id);
  if (!uri) {
    const colour = PALETTE[hash(id) % PALETTE.length];
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" fill="${colour}"/><circle cx="32" cy="25" r="11" fill="#fff" fill-opacity=".92"/><path d="M12 58c2-12 10-19 20-19s18 7 20 19z" fill="#fff" fill-opacity=".92"/></svg>`;
    uri = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
    cache.set(id, uri);
  }
  return uri;
}

/**
 * Swap the API's generic default avatar URL for a VOF one; other URLs pass through
 */
export function vofAvatarSrc(src?: string) {
  if (!src) return src;
  const match = DEFAULT_AVATAR.exec(src);
  return match ? vofAvatarForId(match[1]) : src;
}
