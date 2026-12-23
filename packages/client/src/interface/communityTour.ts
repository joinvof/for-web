/**
 * VOF: one card of a community's tour. Anything left out stays as in the
 * standard tour. Text may have **bold** parts.
 */
export interface TourStep {
  title?: string;
  intro?: string;
  warning?: string;
  points?: string[];
  /**
   * Example rooms for "Spot new messages": unread first, then a mention
   */
  rooms?: string[];
}

/**
 * VOF: a community's own welcome tour. The words come from VOF Guard, which
 * only sends them to that community's members.
 */
export interface CommunityTour {
  welcome?: TourStep;
  unread?: TourStep;
  safe?: TourStep;
}

const isText = (v: unknown) => v === undefined || typeof v === "string";
const isList = (v: unknown) =>
  v === undefined ||
  (Array.isArray(v) && v.every((x) => typeof x === "string"));

function isStep(v: unknown): v is TourStep | undefined {
  if (v === undefined) return true;
  if (typeof v !== "object" || v === null) return false;
  const s = v as Record<string, unknown>;
  return (
    [s.title, s.intro, s.warning].every(isText) &&
    [s.points, s.rooms].every(isList)
  );
}

/**
 * The tour of the community this member joined through, or undefined for the
 * standard one. Never throws and never takes long: the tour waits for it.
 */
export async function fetchCommunityTour(
  apiUrl: string,
  [header, token]: [string, string],
  timeoutMs = 3000,
): Promise<{ server: string; tour: CommunityTour } | undefined> {
  try {
    const res = await fetch(`${apiUrl}/vof/tour`, {
      headers: { [header]: token },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) return;
    const { server, tour } = await res.json();
    if (typeof server !== "string" || typeof tour !== "object" || !tour) return;
    if (![tour.welcome, tour.unread, tour.safe].every(isStep)) return;
    return { server, tour };
  } catch {
    return;
  }
}

/**
 * Split text into plain and **bold** parts
 */
export function boldParts(text: string) {
  return text
    .split("**")
    .map((part, i) => ({ text: part, bold: i % 2 === 1 }))
    .filter((part) => part.text);
}
