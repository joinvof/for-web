// Settings for the Telegram -> VOF migration bot, read from the environment
// (vof-migrate.env on the droplet).

const list = v => String(v ?? '').split(',').map(s => s.trim()).filter(Boolean);
const num = (v, d) => (v === undefined || v === '' || Number.isNaN(Number(v)) ? d : Number(v));
const flag = (v, d) => (v === undefined || v === '' ? d : !/^(0|false|no|off)$/i.test(v));

export const WAVES = ['closed', 'staff', 'early', 'all'];

export function loadSettings(env = process.env) {
  return {
    // Telegram
    tgToken: env.TG_BOT_TOKEN ?? '',
    setupCode: (env.SETUP_CODE ?? '').trim(),
    groupId: env.TG_GROUP_ID ? String(env.TG_GROUP_ID).trim() : '', // else set with /vofsetup
    ownerIds: list(env.TG_OWNER_IDS), // Telegram user ids that can always run admin commands
    staffAdminIds: list(env.STAFF_ADMIN_TG_IDS), // Telegram admins that get VOF Admin
    staffModIds: list(env.STAFF_MOD_TG_IDS), // Telegram admins that get VOF Moderator

    // VOF
    serverId: env.VOF_SERVER_ID ?? '01MA15BH5YSRENYH3VDMBNZ1YG',
    webUrl: (env.VOF_WEB_URL ?? 'https://chat.joinvof.com').replace(/\/+$/, ''),
    adminRoleId: env.ADMIN_ROLE_ID ?? '',
    modRoleId: env.MOD_ROLE_ID ?? '',
    ogRoleId: env.OG_ROLE_ID ?? '', // empty = find or make a role named OG_ROLE_NAME
    ogRoleName: env.OG_ROLE_NAME ?? 'Telegram OG',
    ogRoleColour: env.OG_ROLE_COLOUR ?? '#C9A227',
    serverInvite: env.VOF_SERVER_INVITE ?? '', // empty = the bot makes one in INVITE_CHANNEL
    inviteChannel: env.INVITE_CHANNEL ?? 'Community Lounge',
    alertChannel: env.ALERT_CHANNEL ?? '', // staff-only VOF channel; empty = DM the owners on Telegram
    // auto = give Telegram admins/mods their VOF role; alert = only tell staff; off = nothing
    staffRoles: ['auto', 'alert', 'off'].includes(env.STAFF_ROLES) ? env.STAFF_ROLES : 'auto',

    // Database (the Stoat MongoDB, inside the compose network)
    mongoUrl: env.MONGO_URL ?? 'mongodb://database',
    stoatDb: env.STOAT_DB ?? 'revolt',
    ownDb: env.MIGRATE_DB ?? 'vof_migrate',

    // Behaviour
    startWave: WAVES.includes(env.START_WAVE) ? env.START_WAVE : 'closed',
    codeTtlDays: num(env.CODE_TTL_DAYS, 7),
    maxCodesPerHour: num(env.MAX_CODES_PER_HOUR, 300),
    groupSize: num(env.GROUP_SIZE, 0), // 0 = ask Telegram
    checkSeconds: num(env.CHECK_SECONDS, 20),
    counterMinutes: num(env.COUNTER_MINUTES, 10),
    reserveNames: flag(env.RESERVE_NAMES, true),
    httpPort: num(env.HTTP_PORT, 8090),
  };
}
