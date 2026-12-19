// Names reserved for one member.
//
// The Telegram migration bot (vof-services/migrate) keeps a list of names that
// belong to someone: every moving member's Telegram @username, and the display
// names of Telegram staff. Each name has an owner (their VOF user id, or "" if
// they haven't made their VOF account yet). Nobody else can take a name whose
// skeleton (see names.mjs) is exactly the same.
//
// The list is fetched from RESERVED_NAMES_URL and refreshed every minute. If the
// bot can't be reached, the last list stays in force.

import { skeleton } from "./names.mjs";

export function makeMemberNames({
  url,
  fetchImpl = globalThis.fetch,
  refreshMs = 60_000,
  minLength = 4,
  log = console,
} = {}) {
  let byKey = new Map(); // skeleton -> { name, owner }
  let loadedAt = 0;
  let loading = null;

  async function refresh() {
    if (!url) return false;
    try {
      const res = await fetchImpl(url, { signal: AbortSignal.timeout(5000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const body = await res.json();
      const next = new Map();
      for (const n of body?.names ?? []) {
        const key = skeleton(n?.name ?? "");
        if (key.length < minLength) continue;
        // First owner wins; a staff entry (owner "") is never replaced.
        if (!next.has(key))
          next.set(key, { name: n.name, owner: String(n.owner ?? "") });
      }
      byKey = next;
      loadedAt = Date.now();
      return true;
    } catch (err) {
      log.warn?.(`[guard] reserved member names not refreshed: ${err.message}`);
      loadedAt = Date.now(); // try again after refreshMs, not on every request
      return false;
    }
  }

  async function fresh() {
    if (!url) return;
    if (Date.now() - loadedAt < refreshMs) return;
    loading ??= refresh().finally(() => (loading = null));
    await loading;
  }

  /**
   * @param {string | null | undefined} name
   * @param {string | null | undefined} userId who wants the name
   * @returns {Promise<string | null>} the reserved name it collides with, or null
   */
  async function takenBySomeoneElse(name, userId) {
    if (!name || !url) return null;
    await fresh();
    const hit = byKey.get(skeleton(name));
    if (!hit) return null;
    if (hit.owner && userId && hit.owner === userId) return null;
    return hit.name;
  }

  return { refresh, takenBySomeoneElse, size: () => byKey.size };
}
