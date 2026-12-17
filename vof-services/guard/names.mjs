// Reserved-name checks for VOF Guard.
//
// Scammers rename themselves to look like staff ("MarkZ", "VOF Support",
// "Adm1n"). We reduce every name to a "skeleton" (lowercase, accents
// stripped, look-alike letters and digits folded together, punctuation
// and spaces removed) and compare it with the skeletons of reserved names.

const FOLD = {
  // digits and symbols that stand in for letters
  0: "o",
  1: "i",
  3: "e",
  4: "a",
  5: "s",
  6: "g",
  7: "t",
  8: "b",
  9: "g",
  "@": "a",
  $: "s",
  "|": "i",
  "!": "i",
  l: "i",
  // Cyrillic look-alikes
  а: "a",
  в: "b",
  е: "e",
  ё: "e",
  з: "z",
  і: "i",
  ї: "i",
  ј: "j",
  к: "k",
  м: "m",
  н: "h",
  о: "o",
  р: "p",
  с: "c",
  т: "t",
  у: "y",
  х: "x",
  ѕ: "s",
  ԁ: "d",
  ԛ: "q",
  ԝ: "w",
  // Greek look-alikes
  α: "a",
  β: "b",
  ε: "e",
  ζ: "z",
  η: "n",
  ι: "i",
  κ: "k",
  μ: "m",
  ν: "v",
  ο: "o",
  ρ: "p",
  τ: "t",
  υ: "u",
  χ: "x",
  // small capitals
  ᴀ: "a",
  ʙ: "b",
  ᴄ: "c",
  ᴅ: "d",
  ᴇ: "e",
  ғ: "f",
  ɢ: "g",
  ʜ: "h",
  ɪ: "i",
  ᴊ: "j",
  ᴋ: "k",
  ʟ: "i",
  ᴍ: "m",
  ɴ: "n",
  ᴏ: "o",
  ᴘ: "p",
  ǫ: "q",
  ʀ: "r",
  ꜱ: "s",
  ᴛ: "t",
  ᴜ: "u",
  ᴠ: "v",
  ᴡ: "w",
  ʏ: "y",
  ᴢ: "z",
  // Latin oddities
  ɑ: "a",
  ı: "i",
  ł: "i",
  ß: "ss",
  ø: "o",
  đ: "d",
  ħ: "h",
};

/**
 * Reduce a name to a comparable skeleton.
 * @param {string} input
 * @returns {string}
 */
export function skeleton(input) {
  let s = String(input ?? "")
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase();

  let out = "";
  for (const ch of s) out += FOLD[ch] ?? ch;

  return (
    out
      .replace(/[^a-z0-9]/g, "")
      // multi-letter look-alikes
      .replace(/rn/g, "m")
      .replace(/vv/g, "w")
      .replace(/cl/g, "d")
      // repeated letters ("Maarkkz") collapse to one
      .replace(/(.)\1+/g, "$1")
  );
}

/** Blocked anywhere inside a name. */
export const DEFAULT_CONTAINS = [
  "markz",
  "admin",
  "moderator",
  "support",
  "vof",
  "voicesoffreedom",
  "official",
  "staff",
  "helpdesk",
  "verified",
  "customerservice",
  "customercare",
];

/** Blocked only as a whole word ("Mod" but not "Modern"). */
export const DEFAULT_WORDS = ["mod", "mods", "team", "owner", "ceo", "founder"];

function list(env) {
  return String(env ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * Build a checker from defaults plus optional comma-separated extras.
 * @param {{ contains?: string, words?: string }} extra
 */
export function makeNameChecker(extra = {}) {
  const contains = [...DEFAULT_CONTAINS, ...list(extra.contains)]
    .map(skeleton)
    .filter((s) => s.length >= 3);
  const words = new Set([...DEFAULT_WORDS, ...list(extra.words)].map(skeleton));

  /**
   * @param {string | null | undefined} name
   * @returns {string | null} the reserved term it hits, or null
   */
  return function reservedHit(name) {
    if (!name) return null;
    const full = skeleton(name);
    for (const term of contains) {
      if (full.includes(term)) return term;
    }
    const tokens = String(name)
      .split(/[^\p{L}\p{N}@$|!]+/u)
      .map(skeleton)
      .filter(Boolean);
    for (const token of tokens) {
      if (words.has(token)) return token;
    }
    if (words.has(full)) return full;
    return null;
  };
}
