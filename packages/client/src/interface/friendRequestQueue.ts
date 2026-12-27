/**
 * Sort friend requests for the alert: the ones that arrived while the app was
 * open come first (newest on top), then the ones that were already waiting
 * @param waiting Ids of everyone whose request is waiting
 * @param arrivals Ids in the order they arrived while the app was open
 * @param later Whether the member set this request aside
 * @returns Ids to alert about, most important first
 */
export function requestsToShow(
  waiting: string[],
  arrivals: string[],
  later: (id: string) => boolean,
): string[] {
  const shown = waiting.filter((id) => !later(id));
  const rank = new Map(arrivals.map((id, index) => [id, index]));
  return shown.sort((a, b) => (rank.get(b) ?? -1) - (rank.get(a) ?? -1));
}

/**
 * Find requests that weren't waiting the last time we looked
 * @param waiting Ids waiting now
 * @param before Ids waiting last time, or undefined on the first look
 * @returns Ids that just arrived (none on the first look)
 */
export function newRequests(waiting: string[], before?: string[]): string[] {
  if (!before) return [];
  return waiting.filter((id) => !before.includes(id));
}
