// Who is calling: the Stoat API checks their session token; their roles and join
// date come from the database.

import { ulidTime } from "../migrate/codes.mjs";
import { Refusal } from "./service.mjs";

/** "🏅 Telegram OG" and "telegram og" are the same role. */
const plain = (s) =>
  String(s ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "");

export function makeIdentify({
  settings,
  store,
  fetchImpl = globalThis.fetch,
}) {
  const S = settings;

  async function get(path, token) {
    let res;
    try {
      res = await fetchImpl(`${S.apiUrl}${path}`, {
        headers: { "x-session-token": token, accept: "application/json" },
        signal: AbortSignal.timeout(5000),
      });
    } catch {
      res = { status: 0 };
    }
    if (res.ok) return res.json();
    if (res.status === 401 || res.status === 403 || res.status === 404)
      return null;
    throw new Refusal(
      "unavailable",
      "Invites are busy. Try again in a moment.",
      503,
    );
  }

  /** @returns the caller, or null if the token isn't a signed-in member */
  return async function identify(token) {
    if (!token || token.length > 200) return null;
    const user = await get("/users/@me", token);
    if (!user?._id || user.bot) return null;
    const member = await store.serverMember(S.serverId, user._id);
    const roles = member?.roles ?? [];
    const has = (ids) => roles.some((r) => ids.includes(r.id));
    const noWait =
      has(S.noWaitRoleIds) ||
      (plain(S.noWaitRoleName) !== "" &&
        roles.some((r) => plain(r.name) === plain(S.noWaitRoleName)));
    const privileged = user.privileged === true;
    const admin = privileged || has(S.adminRoleIds);
    return {
      id: user._id,
      privileged,
      admin,
      staff: admin || has(S.staffRoleIds),
      inServer: !!member,
      noWait,
      joinedAt: member?.joinedAt || ulidTime(user._id) || 0,
      timeoutUntil: member?.timeoutUntil ?? 0,
    };
  };
}
