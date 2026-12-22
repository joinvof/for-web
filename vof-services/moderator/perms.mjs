// Who may do what. The bot follows the server's own role settings: a member can
// use a bot command only if their roles already allow the same thing in the app.

export const PERM = {
  ManageChannel: 1n << 0n,
  KickMembers: 1n << 6n,
  BanMembers: 1n << 7n,
  TimeoutMembers: 1n << 8n,
  ViewChannel: 1n << 20n,
  ReadMessageHistory: 1n << 21n,
  SendMessage: 1n << 22n,
  ManageMessages: 1n << 23n,
  BypassSlowmode: 1n << 39n,
};
export const ALL = (1n << 52n) - 1n;

/** Holding any of these makes someone staff: the limits don't apply to them. */
const STAFF = PERM.KickMembers | PERM.BanMembers | PERM.TimeoutMembers | PERM.ManageMessages;

/** Server-wide permissions of a member (channel overrides are not looked at). */
export function permissionsOf(server, userId, roleIds = []) {
  if (server.owner === userId) return ALL;
  let p = BigInt(server.default_permissions ?? 0);
  // Highest rank number first, so higher roles have the last word, as in Stoat.
  const roles = roleIds.map(id => server.roles?.[id]).filter(Boolean)
    .sort((a, b) => (b.rank ?? 0) - (a.rank ?? 0));
  for (const r of roles) {
    p |= BigInt(r.permissions?.a ?? 0);
    p &= ~BigInt(r.permissions?.d ?? 0);
  }
  return p;
}

export const isStaff = perms => (perms & STAFF) !== 0n;
export const can = (perms, name) => (perms & PERM[name]) !== 0n;
