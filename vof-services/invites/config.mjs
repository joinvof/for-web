// Settings for VOF Invites, read from the environment (vof-invites.env on the
// droplet). Change a value there and run `docker compose up -d vof-invites`;
// no new build is needed.

const list = (v) =>
  String(v ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
const num = (v, d) =>
  v === undefined || v === "" || !(Number(v) >= 0) ? d : Number(v);

export function loadSettings(env = process.env) {
  return {
    // The rules
    perMember: num(env.INVITES_PER_MEMBER, 3), // in total, not per month
    linkHours: num(env.LINK_HOURS, 48),
    waitHours: num(env.WAIT_HOURS, 24), // after joining the server
    maxLinksPerDay: num(env.MAX_LINKS_PER_DAY, 10), // stops make/cancel loops

    // VOF
    serverId: env.VOF_SERVER_ID || "01MA15BH5YSRENYH3VDMBNZ1YG",
    webUrl: (env.VOF_WEB_URL || "https://chat.joinvof.com").replace(/\/+$/, ""),
    apiUrl: (env.API_URL || "http://api:14702").replace(/\/+$/, ""),
    noWaitRoleIds: list(env.NO_WAIT_ROLE_IDS),
    noWaitRoleName: env.NO_WAIT_ROLE_NAME ?? "Telegram OG",
    // No limit and no wait for these (moderators and admins)
    staffRoleIds: list(env.STAFF_ROLE_IDS),
    // Can stop one member's invites; platform admins always can
    adminRoleIds: list(env.ADMIN_ROLE_IDS),

    // Database (the Stoat MongoDB, inside the compose network)
    mongoUrl: env.MONGO_URL || "mongodb://database",
    stoatDb: env.STOAT_DB || "revolt",
    ownDb: env.INVITES_DB || "vof_invites",

    port: num(env.PORT, 8080),
    prefix: (env.PATH_PREFIX || "/vof-invites").replace(/\/+$/, ""),
    checkSeconds: num(env.CHECK_SECONDS, 20),
  };
}
