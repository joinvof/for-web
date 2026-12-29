/** Stoat keeps at most this many characters of a reason */
export const MAX_REASON = 500;

/**
 * VOF: request options that carry why staff did something. Stoat keeps it in its audit
 * log, and the moderation bot posts it in Staff Alerts.
 *
 * A header can only hold plain characters, so curly quotes and accents (which phones add
 * by themselves) become plain ones and emoji are left out.
 * @param reason Reason, as typed
 * @returns Options for an API request
 */
export function withReason(reason: string) {
  const plain = reason
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/\u2026/g, "...")
    .normalize("NFKD")
    .replace(/\s+/g, " ")
    .replace(/[^\x20-\x7e]/g, "")
    .trim()
    .slice(0, MAX_REASON);

  return plain ? { headers: { "X-Audit-Log-Reason": plain } } : {};
}
