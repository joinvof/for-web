/**
 * VOF: spots a likely typo in the part of an email after the @, such as
 * "ail.com" for "aol.com". The confirmation email would go to the wrong place
 * and use up the person's one-time code, so sign-up asks before going on.
 */

/** Where most members have their email. A typo is only ever corrected to these. */
const COMMON = [
  "gmail.com",
  "yahoo.com",
  "aol.com",
  "hotmail.com",
  "outlook.com",
  "icloud.com",
  "comcast.net",
  "msn.com",
  "live.com",
  "att.net",
  "sbcglobal.net",
  "verizon.net",
  "bellsouth.net",
  "cox.net",
  "charter.net",
  "ymail.com",
  "protonmail.com",
  "proton.me",
  "earthlink.net",
  "optonline.net",
  "centurylink.net",
  "windstream.net",
  "frontier.com",
  "rocketmail.com",
];

/** Real providers whose names look like a typo of one above */
const REAL = new Set([
  ...COMMON,
  "mail.com",
  "email.com",
  "gmx.com",
  "gmx.net",
  "aim.com",
  "me.com",
  "mac.com",
  "pm.me",
  "proton.ch",
  "protonmail.ch",
  "tmail.com",
  "hotmail.net",
  "comcast.com",
  "frontiernet.net",
  "live.net",
]);

/** Providers with addresses in many countries, such as yahoo.co.uk */
const WORLDWIDE = /^(yahoo|hotmail|outlook|live|msn|aol|ymail)\.(.+)$/;
const COUNTRY = /^(?:com?\.)?[a-z]{2}$/;
/** Endings that are a slip for .com far more often than a country */
const SLIPS = ["co", "cm", "om"];

/** How many letters to add, drop, change or swap to get from a to b */
function distance(a: string, b: string) {
  const rows = [Array.from({ length: b.length + 1 }, (_, j) => j)];
  for (let i = 1; i <= a.length; i++) {
    rows[i] = [i];
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      rows[i][j] = Math.min(
        rows[i - 1][j] + 1,
        rows[i][j - 1] + 1,
        rows[i - 1][j - 1] + cost,
      );
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1])
        rows[i][j] = Math.min(rows[i][j], rows[i - 2][j - 2] + 1);
    }
  }
  return rows[a.length][b.length];
}

/**
 * The email this person most likely meant
 * @param email Email as typed
 * @returns Corrected email, or undefined if it looks fine
 */
export function likelyEmail(email: string): string | undefined {
  const at = email.trim().lastIndexOf("@");
  if (at < 1) return;

  const user = email.trim().slice(0, at);
  const domain = email
    .trim()
    .slice(at + 1)
    .toLowerCase();
  if (!domain || REAL.has(domain)) return;

  const ending = WORLDWIDE.exec(domain)?.[2];
  if (ending && COUNTRY.test(ending) && !SLIPS.includes(ending)) return;

  // The right name with the wrong ending, such as aol.ail or gmail.net
  const name = domain.split(".")[0];
  const sameName = COMMON.find((known) => known.split(".")[0] === name);
  if (sameName) return `${user}@${sameName}`;

  let best: string | undefined;
  let bestDistance = Infinity;
  for (const known of COMMON) {
    // Short names are close to many real ones, so only one slip counts there
    const allowed = known.indexOf(".") < 5 ? 1 : 2;
    const d = distance(domain, known);
    if (d <= allowed && d < bestDistance) {
      best = known;
      bestDistance = d;
    }
  }

  return best && `${user}@${best}`;
}
