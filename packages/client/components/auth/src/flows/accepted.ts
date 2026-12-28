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

type SessionHeader = [string, string];

/**
 * What someone already on VOF still has to accept, or undefined if nothing.
 * Never throws: if the answer doesn't come, they are asked another time.
 */
export async function fetchToAccept(
  apiUrl: string,
  [header, token]: SessionHeader,
): Promise<"adult" | "teen" | undefined> {
  try {
    const res = await fetch(`${apiUrl}/vof/accepted`, {
      headers: { [header]: token },
    });
    if (!res.ok) return;
    const { ask } = await res.json();
    return ask === "adult" || ask === "teen" ? ask : undefined;
  } catch {
    return;
  }
}

/**
 * Save that they accepted
 */
export async function sendAccepted(
  apiUrl: string,
  [header, token]: SessionHeader,
  who: "adult" | "teen",
) {
  const res = await fetch(`${apiUrl}/vof/accepted`, {
    method: "POST",
    headers: { [header]: token, ...acceptedHeader(who) },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
}
