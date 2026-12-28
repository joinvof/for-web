/**
 * "Last updated" dates of the pages people agree to at sign-up. A test checks
 * that they match the pages.
 */
export const TERMS_DATE = "2026-12-22";
export const PRIVACY_DATE = "2026-12-28";

/**
 * Header that tells VOF Guard what was ticked, so it can keep a record. The
 * format is shared with guard/accepted.mjs in vof-services.
 */
export function acceptedHeader(who: "adult" | "teen") {
  return {
    "x-vof-accepted": `${who}; terms=${TERMS_DATE}; privacy=${PRIVACY_DATE}`,
  };
}
