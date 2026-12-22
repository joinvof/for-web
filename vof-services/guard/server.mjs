// VOF Guard: a small proxy that sits between Caddy and the Stoat API for a
// handful of write routes. It enforces VOF's anti-impostor rules without
// forking the Stoat backend, and keeps login / sign-up records.
//
// Caddy only sends the guarded routes here (see README.md). Anything else
// that reaches this service is passed straight through.

import { appendFile, mkdir, readdir, unlink } from "node:fs/promises";
import http from "node:http";
import { dirname, join } from "node:path";

import { InviteLedger } from "./invites.mjs";
import { makeLinkChecker } from "./links.mjs";
import { makeMemberNames } from "./members.mjs";
import { makeNameChecker } from "./names.mjs";

const env = process.env;
const flag = (name, def = true) =>
  env[name] === undefined ? def : !/^(0|false|no|off)$/i.test(env[name]);

export const config = {
  port: Number(env.PORT || 8080),
  upstream: new URL(env.UPSTREAM || "http://api:14702"),
  serverId: env.VOF_SERVER_ID || "",
  staffRoleIds: (env.STAFF_ROLE_IDS || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean),
  verifiedRoleId: (env.VERIFIED_ROLE_ID || "").trim(),
  logDir: env.LOG_DIR || "/data/logs",
  retentionDays: Number(env.RETENTION_DAYS || 90),
  enforceNames: flag("ENFORCE_NAMES"),
  enforceLinks: flag("ENFORCE_LINKS"),
  enforceUploads: flag("ENFORCE_UPLOADS"),
  // Channels where everyone who can post may also attach files (bug reports)
  uploadChannelIds: (env.UPLOAD_CHANNEL_IDS || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean),
  enforceFriendRequests: flag("ENFORCE_FRIEND_REQUESTS"),
  enforceMasquerade: flag("ENFORCE_MASQUERADE"),
  enforceBots: flag("ENFORCE_BOTS"),
  enforceAvatars: flag("ENFORCE_AVATARS"),
  enforceOneUseInvites: flag("ENFORCE_ONE_USE_INVITES"),
  autoJoinInvite: (env.AUTO_JOIN_INVITE || "").trim(),
  autoJoinTimeoutMs: Number(env.AUTO_JOIN_TIMEOUT_MS || 5000),
  reservedNamesUrl: (env.RESERVED_NAMES_URL || "").trim(),
  // Token of the platform bot that removes offensive statuses for moderators
  statusBotToken: (env.STATUS_BOT_TOKEN || "").trim(),
  allowedLinkDomains: (env.ALLOWED_LINK_DOMAINS ?? "joinvof.com").split(","),
};

const reservedHit = makeNameChecker({
  contains: env.RESERVED_CONTAINS,
  words: env.RESERVED_WORDS,
});
const hasLink = makeLinkChecker(config.allowedLinkDomains);
const memberNames = makeMemberNames({ url: config.reservedNamesUrl });
const invites = new InviteLedger({
  file: join(dirname(config.logDir), "used-invites.txt"),
  logDir: config.logDir,
});
let invitesReady = null;

const MESSAGES = {
  status_off:
    "Removing a status isn't switched on for moderators yet. Ask a VOF admin.",
  status_member: "You can only do this for members of the MarkZ server.",
  status_staff: "Only VOF admins can remove a staff member's status.",
  name: "That name is reserved for VOF staff. Please choose a different name.",
  links:
    "Links are for Verified members only. Get Verified to share links, or ask a moderator.",
  uploads:
    "Images and files are for Verified members only. Get Verified to share them.",
  friends:
    "Only Verified members can send friend requests. You can still accept requests sent to you.",
  masquerade: "Posting under another name is not allowed.",
  bots: "Only VOF admins can create bots.",
  avatars:
    "Profile pictures are for Verified members only. Get Verified to add one.",
  member_name:
    "That name belongs to another member who moved over from Telegram. Please choose a different name.",
  invite_used:
    "That invite code has already been used. Each code works once. Ask the person who invited you, or the VOF Telegram bot, for a new one.",
};

/**
 * Why a name can't be used, or null.
 * @param {string | null | undefined} name
 * @param {string | null | undefined} userId who wants it
 * @param {boolean} staff
 */
async function nameReason(name, userId, staff) {
  if (typeof name !== "string" || !config.enforceNames || staff) return null;
  if (reservedHit(name)) return "name";
  if (await memberNames.takenBySomeoneElse(name, userId)) return "member_name";
  return null;
}

// ---------------------------------------------------------------- logging

function today(d = new Date()) {
  return d.toISOString().slice(0, 10);
}

let logDirReady = null;
export async function record(event) {
  try {
    logDirReady ??= mkdir(config.logDir, { recursive: true });
    await logDirReady;
    const line = JSON.stringify({ at: new Date().toISOString(), ...event });
    await appendFile(join(config.logDir, `${today()}.jsonl`), line + "\n");
  } catch (err) {
    console.error("[guard] could not write record", err);
  }
}

export async function pruneLogs(now = Date.now()) {
  const cutoff = today(new Date(now - config.retentionDays * 86400_000));
  let files = [];
  try {
    files = await readdir(config.logDir);
  } catch {
    return;
  }
  for (const f of files) {
    const m = /^(\d{4}-\d{2}-\d{2})\.jsonl$/.exec(f);
    if (m && m[1] < cutoff)
      await unlink(join(config.logDir, f)).catch(() => {});
  }
}

// "Seen" records: the first request per user, per IP, per day.
const seen = new Set();
let seenDay = today();
function markSeen(userId, ip, ua) {
  const day = today();
  if (day !== seenDay) {
    seen.clear();
    seenDay = day;
  }
  const key = `${userId}|${ip}`;
  if (seen.has(key)) return;
  seen.add(key);
  record({ event: "seen", user_id: userId, ip, ua });
}

// ---------------------------------------------------------------- upstream

/**
 * Call the Stoat API.
 * @returns {Promise<{ status: number, headers: http.IncomingHttpHeaders, body: Buffer }>}
 */
function upstreamRequest(method, path, headers, body, timeoutMs) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: config.upstream.hostname,
        port: config.upstream.port || 80,
        method,
        path,
        headers,
        signal: timeoutMs ? AbortSignal.timeout(timeoutMs) : undefined,
      },
      (res) => {
        const chunks = [];
        res.on("data", (c) => chunks.push(c));
        res.on("end", () =>
          resolve({
            status: res.statusCode ?? 502,
            headers: res.headers,
            body: Buffer.concat(chunks),
          }),
        );
        res.on("error", reject);
      },
    );
    req.on("error", reject);
    if (body?.length) req.write(body);
    req.end();
  });
}

async function apiGet(path, token) {
  const res = await upstreamRequest("GET", path, {
    "x-session-token": token,
    accept: "application/json",
  });
  if (res.status < 200 || res.status >= 300) return null;
  try {
    return JSON.parse(res.body.toString("utf8"));
  } catch {
    return null;
  }
}

// Who is calling, and which VOF roles they hold. Cached for a minute.
const identityCache = new Map();
async function identify(token) {
  if (!token) return null;
  const hit = identityCache.get(token);
  if (hit && hit.exp > Date.now()) return hit.value;

  const user = await apiGet("/users/@me", token);
  if (!user?._id) return null;

  let roles = [];
  if (config.serverId) {
    const member = await apiGet(
      `/servers/${encodeURIComponent(config.serverId)}/members/${encodeURIComponent(user._id)}`,
      token,
    );
    roles = Array.isArray(member?.roles) ? member.roles : [];
  }

  const admin = Boolean(user.privileged);
  const staff = admin || roles.some((r) => config.staffRoleIds.includes(r));
  const verified =
    staff ||
    (config.verifiedRoleId !== "" && roles.includes(config.verifiedRoleId));
  const value = {
    id: user._id,
    username: user.username,
    admin,
    staff,
    verified,
  };

  if (identityCache.size > 20000) identityCache.clear();
  identityCache.set(token, { value, exp: Date.now() + 60_000 });
  return value;
}

/**
 * Put a brand new member in the community server, using their own session and
 * a server invite. Runs before the app hears that sign-up finished, so the
 * server is already there when it first loads. A failure is only recorded:
 * it must never break the sign-up itself.
 */
async function autoJoin(ctx, userId) {
  if (!config.autoJoinInvite || !ctx.token) return;
  let status = 0;
  let error;
  // One more try if the API is briefly unavailable
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await upstreamRequest(
        "POST",
        `/invites/${encodeURIComponent(config.autoJoinInvite)}`,
        {
          "x-session-token": String(ctx.token),
          "x-forwarded-for": ctx.ip,
          accept: "application/json",
        },
        undefined,
        config.autoJoinTimeoutMs,
      );
      status = res.status;
      error = undefined;
      if (status < 500) break;
    } catch (err) {
      status = 0;
      error = err.message;
    }
  }
  const ok = status >= 200 && status < 300;
  if (!ok)
    console.error(
      `[guard] auto-join failed for ${userId}: ${error ?? `HTTP ${status}`}`,
    );
  await record({
    event: ok ? "auto_join" : "auto_join_failed",
    user_id: userId,
    ...(ok ? {} : { status, error }),
  });
}

/** True if this request only removes someone else's status text. */
function isStatusRemoval(ctx) {
  const target = ctx.params[0];
  const keys = Object.keys(ctx.json ?? {});
  return (
    target !== "@me" &&
    target !== ctx.who?.id &&
    keys.length === 1 &&
    Array.isArray(ctx.json.remove) &&
    ctx.json.remove.length === 1 &&
    ctx.json.remove[0] === "StatusText"
  );
}

/**
 * Why a moderator can't remove this member's status, or null.
 * Stoat only lets instance admins edit another account, so for moderators the
 * guard sends this one fixed edit itself, as a platform bot.
 */
async function statusRemovalReason(ctx) {
  if (!config.statusBotToken) return "status_off";
  const [user, member] = await Promise.all([
    apiGet(`/users/${encodeURIComponent(ctx.params[0])}`, ctx.token),
    apiGet(
      `/servers/${encodeURIComponent(config.serverId)}/members/${encodeURIComponent(ctx.params[0])}`,
      ctx.token,
    ),
  ]);
  if (!user || !member) return "status_member";
  if (
    user.privileged ||
    (member.roles ?? []).some((r) => config.staffRoleIds.includes(r))
  )
    return "status_staff";
  return null;
}

async function removeStatus(ctx) {
  const res = await upstreamRequest(
    "PATCH",
    `/users/${encodeURIComponent(ctx.params[0])}`,
    {
      "x-bot-token": config.statusBotToken,
      "content-type": "application/json",
      accept: "application/json",
    },
    Buffer.from(JSON.stringify({ remove: ["StatusText"] })),
  );
  const ok = res.status >= 200 && res.status < 300;
  if (!ok) console.error(`[guard] status removal failed: HTTP ${res.status}`);
  await record({
    event: ok ? "status_removed" : "status_remove_failed",
    by: ctx.who.id,
    user_id: ctx.params[0],
    ip: ctx.ip,
    ...(ok ? {} : { status: res.status }),
  });
  // Don't pass on the reply: the bot may see more of the account than mods do
  return ok
    ? { status: 200, body: { _id: ctx.params[0] } }
    : { status: 502, body: { type: "InternalError", location: "vof-guard" } };
}

// ---------------------------------------------------------------- rules

/**
 * Each rule: method, path pattern, optional check (returns a reason key to
 * block), optional serve hook (answers the request itself, or returns null)
 * and optional after hook (sees the API's reply, for records).
 */
export const rules = [
  {
    method: "POST",
    re: /^\/auth\/account\/create$/,
    check: async (ctx) => {
      const code = ctx.json?.invite;
      if (!config.enforceOneUseInvites || typeof code !== "string" || !code)
        return null;
      invitesReady ??= invites.load();
      await invitesReady;
      if (!invites.hold(code)) return "invite_used";
      ctx.heldInvite = code;
      return null;
    },
    after: async (ctx, res, out) => {
      if (ctx.heldInvite) {
        if (res.status < 300) await invites.markUsed(ctx.heldInvite);
        else invites.release(ctx.heldInvite);
      }
      await record({
        event: res.status < 300 ? "account_create" : "account_create_failed",
        status: res.status,
        email: ctx.json?.email,
        invite: ctx.json?.invite,
        ip: ctx.ip,
        ua: ctx.ua,
      });
    },
  },
  {
    method: "POST",
    re: /^\/auth\/session\/login$/,
    after: (ctx, res, out) => {
      if (out?.user_id) {
        record({
          event: "login",
          user_id: out.user_id,
          ip: ctx.ip,
          ua: ctx.ua,
          result: out.result,
        });
      } else {
        record({
          event: out?.result === "MFA" ? "login_mfa_required" : "login_failed",
          status: res.status,
          email: ctx.json?.email,
          ip: ctx.ip,
          ua: ctx.ua,
        });
      }
    },
  },
  {
    method: "POST",
    re: /^\/onboard\/complete$/,
    check: async (ctx) => {
      if (!config.enforceNames) return null;
      if (reservedHit(ctx.json?.username)) return "name";
      // Before onboarding there is no user yet; the account id is the user id.
      const account = ctx.token
        ? await apiGet("/auth/account/", String(ctx.token))
        : null;
      return nameReason(ctx.json?.username, account?._id, false);
    },
    after: async (ctx, res, out) => {
      if (res.status >= 300) return;
      await record({
        event: "onboard",
        user_id: out?._id,
        username: ctx.json?.username,
        ip: ctx.ip,
        ua: ctx.ua,
      });
      await autoJoin(ctx, out?._id);
    },
  },
  {
    method: "PATCH",
    re: /^\/users\/@me\/username$/,
    identify: true,
    check: (ctx) => nameReason(ctx.json?.username, ctx.who?.id, ctx.who?.staff),
    after: (ctx, res) =>
      res.status < 300 &&
      record({
        event: "username_change",
        user_id: ctx.who?.id,
        username: ctx.json?.username,
        ip: ctx.ip,
      }),
  },
  {
    method: "PATCH",
    re: /^\/users\/([^/]+)$/,
    identify: true,
    serve: (ctx) =>
      ctx.who?.staff && !ctx.who.admin && isStatusRemoval(ctx)
        ? removeStatus(ctx)
        : null,
    check: async (ctx) => {
      if (ctx.who?.staff && !ctx.who.admin && isStatusRemoval(ctx))
        return statusRemovalReason(ctx);
      const why = await nameReason(
        ctx.json?.display_name,
        ctx.who?.id,
        ctx.who?.staff,
      );
      if (why) return why;
      // Impostors copy staff photos, so new profile pictures need Verified.
      // Removing a picture is always allowed.
      if (config.enforceAvatars && !ctx.who?.verified && ctx.json?.avatar)
        return "avatars";
      return null;
    },
    after: (ctx, res) =>
      res.status < 300 &&
      ctx.json?.display_name !== undefined &&
      record({
        event: "display_name_change",
        user_id: ctx.who?.id,
        display_name: ctx.json.display_name,
        ip: ctx.ip,
      }),
  },
  {
    method: "PATCH",
    re: /^\/servers\/([^/]+)\/members\/([^/]+)$/,
    identify: true,
    // The name belongs to the member being renamed, not to whoever renames them.
    check: (ctx) =>
      nameReason(
        ctx.json?.nickname,
        ctx.params[1] === "@me" ? ctx.who?.id : ctx.params[1],
        ctx.who?.staff,
      ),
    after: (ctx, res) =>
      res.status < 300 &&
      ctx.json?.nickname !== undefined &&
      record({
        event: "nickname_change",
        by: ctx.who?.id,
        server: ctx.params[0],
        member: ctx.params[1],
        nickname: ctx.json.nickname,
      }),
  },
  {
    method: "POST",
    re: /^\/users\/friend$/,
    identify: true,
    check: (ctx) =>
      config.enforceFriendRequests && !ctx.who?.verified ? "friends" : null,
  },
  {
    method: "PUT",
    re: /^\/users\/([^/]+)\/friend$/,
    identify: true,
    check: async (ctx) => {
      if (!config.enforceFriendRequests || ctx.who?.verified) return null;
      // Accepting a request someone sent you is always fine.
      const target = await apiGet(
        `/users/${encodeURIComponent(ctx.params[0])}`,
        ctx.token,
      );
      return target?.relationship === "Incoming" ? null : "friends";
    },
  },
  {
    method: "POST",
    re: /^\/channels\/([^/]+)\/messages$/,
    identify: true,
    check: (ctx) => messageCheck(ctx, true),
  },
  {
    method: "PATCH",
    re: /^\/channels\/([^/]+)\/messages\/([^/]+)$/,
    identify: true,
    check: (ctx) => messageCheck(ctx, false),
  },
  {
    method: "POST",
    re: /^\/bots\/create$/,
    identify: true,
    check: (ctx) => (config.enforceBots && !ctx.who?.admin ? "bots" : null),
  },
];

function messageCheck(ctx, isNew) {
  const who = ctx.who;
  const m = ctx.json ?? {};
  if (isNew && config.enforceMasquerade && !who?.staff && m.masquerade)
    return "masquerade";
  if (who?.verified) return null;
  if (
    config.enforceLinks &&
    (hasLink(m.content) || (Array.isArray(m.embeds) && m.embeds.length))
  )
    return "links";
  if (
    isNew &&
    config.enforceUploads &&
    !config.uploadChannelIds.includes(ctx.params[0]) &&
    Array.isArray(m.attachments) &&
    m.attachments.length
  )
    return "uploads";
  return null;
}

// ---------------------------------------------------------------- server

function clientIp(req) {
  const xff = req.headers["x-forwarded-for"];
  const first = (Array.isArray(xff) ? xff[0] : xff)?.split(",")[0]?.trim();
  return first || req.socket.remoteAddress || "";
}

function readBody(req, limit = 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (c) => {
      size += c.length;
      if (size > limit) {
        reject(Object.assign(new Error("body too large"), { status: 413 }));
        req.destroy();
      } else chunks.push(c);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    "content-type": "application/json",
    "content-length": Buffer.byteLength(body),
  });
  res.end(body);
}

const HOP = new Set([
  "connection",
  "keep-alive",
  "transfer-encoding",
  "upgrade",
  "content-length",
]);

export async function handle(req, res) {
  const path = (req.url || "/").split("?")[0];

  if (path === "/__guard/health") return sendJson(res, 200, { ok: true });

  let params = null;
  const rule = rules.find(
    (r) => r.method === req.method && (params = r.re.exec(path)),
  );

  const body = await readBody(req);
  const ctx = {
    path,
    params: params ? params.slice(1).map(decodeURIComponent) : [],
    ip: clientIp(req),
    ua: String(req.headers["user-agent"] || "").slice(0, 300),
    token: req.headers["x-session-token"],
    bot: Boolean(req.headers["x-bot-token"]),
    json: null,
    who: null,
  };
  try {
    ctx.json = body.length ? JSON.parse(body.toString("utf8")) : null;
  } catch {
    ctx.json = null;
  }

  if (rule && !ctx.bot) {
    if (rule.identify && ctx.token) {
      ctx.who = await identify(String(ctx.token));
      if (ctx.who) markSeen(ctx.who.id, ctx.ip, ctx.ua);
    }
    const reason = rule.check ? await rule.check(ctx) : null;
    if (reason) {
      record({
        event: "blocked",
        reason,
        path,
        user_id: ctx.who?.id,
        ip: ctx.ip,
      });
      return sendJson(res, 403, {
        type: "VofBlocked",
        reason,
        message: MESSAGES[reason],
      });
    }
    const served = rule.serve ? await rule.serve(ctx) : null;
    if (served) return sendJson(res, served.status, served.body);
  }

  const headers = {};
  for (const [k, v] of Object.entries(req.headers))
    if (!HOP.has(k)) headers[k] = v;
  if (body.length) headers["content-length"] = String(body.length);

  const up = await upstreamRequest(req.method, req.url, headers, body);

  if (rule?.after) {
    let out = null;
    try {
      out = JSON.parse(up.body.toString("utf8"));
    } catch {
      /* not json */
    }
    try {
      await rule.after(ctx, up, out);
    } catch (err) {
      console.error("[guard] after hook failed", err);
    }
  }

  const outHeaders = {};
  for (const [k, v] of Object.entries(up.headers))
    if (!HOP.has(k)) outHeaders[k] = v;
  outHeaders["content-length"] = String(up.body.length);
  res.writeHead(up.status, outHeaders);
  res.end(up.body);
}

export function start() {
  const server = http.createServer((req, res) => {
    handle(req, res).catch((err) => {
      console.error("[guard] request failed", err);
      if (!res.headersSent)
        sendJson(res, err.status || 502, {
          type: "InternalError",
          location: "vof-guard",
        });
      else res.end();
    });
  });
  server.listen(config.port, () => {
    console.log(
      `[guard] listening on :${config.port}, upstream ${config.upstream.origin}, server ${config.serverId || "(none)"}, ` +
        `staff roles ${config.staffRoleIds.length}, verified role ${config.verifiedRoleId || "(none)"}, ` +
        `upload channels ${config.uploadChannelIds.length}, ` +
        `member names ${config.reservedNamesUrl || "(off)"}, ` +
        `auto-join ${config.autoJoinInvite ? "on" : "(off)"}, ` +
        `status removal ${config.statusBotToken ? "on" : "(off)"}`,
    );
  });
  pruneLogs();
  invitesReady ??= invites.load();
  setInterval(pruneLogs, 6 * 3600_000).unref();
  return server;
}

if (import.meta.url === `file://${process.argv[1]}`) start();
