// Settings for the moderation bot, read from vof-moderator.env on the droplet.

const list = v => String(v ?? '').split(',').map(s => s.trim()).filter(Boolean);
const num = (v, d) => (v === undefined || v === '' || Number.isNaN(Number(v)) ? d : Number(v));
const flag = (v, d) => (v === undefined || v === '' ? d : !/^(0|false|no|off)$/i.test(v));

export function loadSettings(env = process.env) {
  return {
    serverId: env.VOF_SERVER_ID ?? '',
    alertChannel: env.ALERT_CHANNEL ?? '🛡 Staff Alerts',
    welcomeChannel: env.WELCOME_CHANNEL ?? 'Community Lounge',
    rulesChannel: env.RULES_CHANNEL ?? 'Rules',
    dataDir: env.DATA_DIR ?? '/data',

    // Post "Report message" and "Report user" reports in the staff channel
    reports: flag(env.REPORTS, true),
    reportsSeconds: Math.max(2, num(env.REPORTS_SECONDS, 10)),
    // The first time it runs, also post reports from this many days back
    reportsFirstDays: num(env.REPORTS_FIRST_DAYS, 7),
    mongoUrl: env.MONGO_URL || 'mongodb://database',
    webUrl: (env.VOF_WEB_URL || 'https://chat.joinvof.com').replace(/\/+$/, ''),

    // false = watch only: tell staff what it would do, but delete and mute nothing
    enforce: flag(env.ENFORCE, true),

    // Too many messages in a short time, in any mix of channels
    floodCount: num(env.FLOOD_MESSAGES, 10),
    floodSeconds: num(env.FLOOD_SECONDS, 20),
    // After a flood, also remove what that member posted just before it
    floodCleanSeconds: num(env.FLOOD_CLEAN_SECONDS, 120),

    // The same text again and again (short texts like "Amen" never count)
    repeatCount: num(env.REPEAT_MESSAGES, 3),
    repeatMinutes: num(env.REPEAT_MINUTES, 10),
    repeatMinLetters: num(env.REPEAT_MIN_LETTERS, 25),

    // New members: tighter limits for their first hours, unless they hold a trusted role
    newHours: num(env.NEW_MEMBER_HOURS, 24),
    newFloodCount: num(env.NEW_FLOOD_MESSAGES, 5),
    newFloodSeconds: num(env.NEW_FLOOD_SECONDS, 10),
    newMaxMentions: num(env.NEW_MAX_MENTIONS, 5),
    trustedRoles: list(env.TRUSTED_ROLES ?? 'Verified,Telegram OG').map(s => s.toLowerCase()),
    // The same long text from this many different new members
    copyAccounts: num(env.COPY_ACCOUNTS, 3),
    copyMinLetters: num(env.COPY_MIN_LETTERS, 40),

    // Mute lengths for the 1st, 2nd, 3rd... time within STRIKE_DAYS
    muteMinutes: list(env.MUTE_MINUTES ?? '10,60,1440').map(Number).filter(n => n > 0),
    strikeDays: num(env.STRIKE_DAYS, 7),

    // Welcomes are grouped, so a wave of arrivals is one message
    welcomeDelaySeconds: num(env.WELCOME_DELAY_SECONDS, 30),
    welcomeGapMinutes: num(env.WELCOME_GAP_MINUTES, 5),
    welcomeMaxNames: num(env.WELCOME_MAX_NAMES, 10),
  };
}

export const DEFAULT_WELCOME = `👋 Welcome to {server}, {names}!

Please read {rules} first, then say hello right here.
• VOF staff will never message you first about money, crypto or your account. If someone does, tell a moderator.
• Links and photos are for Verified members. Questions? Just ask in this room.`;
