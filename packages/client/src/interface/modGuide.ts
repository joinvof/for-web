/**
 * VOF: the moderators' guide. This code is public, so it only knows how to show
 * the guide. VOF Guard has the words and sends them to staff only.
 */
export interface ModGuide {
  /**
   * Server whose staff it is for
   */
  server: string;
  /**
   * A whole page, to be shown in a sandboxed frame
   */
  html: string;
}

/**
 * The guide, or undefined for everyone it isn't meant for. Never throws.
 */
export async function fetchModGuide(
  apiUrl: string,
  [header, token]: [string, string],
): Promise<ModGuide | undefined> {
  try {
    const res = await fetch(`${apiUrl}/vof/mod-guide`, {
      headers: { [header]: token },
    });
    if (!res.ok) return;
    const { server, html } = await res.json();
    if (typeof server !== "string" || typeof html !== "string") return;
    return { server, html };
  } catch {
    return;
  }
}

/**
 * What the guide may ask the app to do
 */
export function parseGuideRequest(
  data: unknown,
): { close: true } | { open: string } | undefined {
  if (typeof data !== "object" || data === null) return;
  const message = data as Record<string, unknown>;
  if (message.vofModGuide !== true) return;
  if (message.close === true) return { close: true };
  if (typeof message.open === "string" && message.open)
    return { open: message.open };
}
