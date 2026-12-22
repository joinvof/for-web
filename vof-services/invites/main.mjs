#!/usr/bin/env node
// VOF Invites: members invite friends with personal one-use links.
//
//   node invites/main.mjs           run the service (what Docker does)
//   node invites/main.mjs --check   check the database and roles, then exit
//
//   GET  /vof-invites/me                        my invites
//   POST /vof-invites/create                    make a link
//   POST /vof-invites/cancel        {code}      cancel an unused link
//   GET  /vof-invites/member/<id>               admins: who invited whom
//   POST /vof-invites/member/<id>   {stopped}   admins: stop or allow a member
//   POST /vof-invites/pause         {paused}    platform admins: the main switch
//   GET  /vof-invites/status                    are invites on? (shows the button)
//   GET  /vof-invites/health
//
// Every call but the last two needs the member's own x-session-token.

import { realpathSync } from "node:fs";
import http from "node:http";
import { fileURLToPath } from "node:url";

import { ULID_RE } from "../migrate/codes.mjs";
import { loadSettings } from "./config.mjs";
import { makeIdentify } from "./identity.mjs";
import { Invites, Refusal } from "./service.mjs";
import { MongoStore } from "./store.mjs";

const stamp = () => new Date().toISOString();
const log = {
  info: (...a) => console.log(stamp(), ...a),
  error: (...a) => console.error(stamp(), "ERROR", ...a),
};

async function readJson(req) {
  let body = "";
  for await (const chunk of req) {
    body += chunk;
    if (body.length > 2000) throw new Refusal("bad_request", "Too long.", 413);
  }
  try {
    return JSON.parse(body || "{}") ?? {};
  } catch {
    throw new Refusal("bad_request", "That didn't make sense.", 400);
  }
}

function flagFrom(body, key) {
  if (typeof body[key] !== "boolean")
    throw new Refusal("bad_request", `"${key}" must be true or false.`, 400);
  return body[key];
}

export function makeServer({ settings, invites, identify, logger = log }) {
  async function route(req) {
    const path = (req.url ?? "/").split("?")[0];
    const sub = path.startsWith(`${settings.prefix}/`)
      ? path.slice(settings.prefix.length)
      : path;
    if (sub === "/health") return { ok: true };
    if (sub === "/status") return { ok: true, on: await invites.isOn() };

    const target = /^\/member\/([^/]+)$/.exec(sub)?.[1];
    if (target && !ULID_RE.test(target))
      throw new Refusal("bad_request", "That isn't a member id.", 400);
    const action = `${req.method} ${target ? "/member" : sub}`;
    const actions = {
      "GET /me": (who) => invites.overview(who),
      "POST /create": (who) => invites.create(who),
      "POST /cancel": (who, body) => invites.cancel(who, String(body.code)),
      "GET /member": (who) => invites.inspect(who, target),
      "POST /member": (who, body) =>
        invites.setStopped(who, target, flagFrom(body, "stopped")),
      "POST /pause": (who, body) =>
        invites.setPaused(who, flagFrom(body, "paused")),
    };
    if (!Object.hasOwn(actions, action))
      throw new Refusal("not_found", "Not found.", 404);

    const body = req.method === "POST" ? await readJson(req) : {};
    const who = await identify(String(req.headers["x-session-token"] ?? ""));
    if (!who)
      throw new Refusal("signed_out", "Sign in to VOF to invite friends.", 401);
    return actions[action](who, body);
  }

  return http.createServer(async (req, res) => {
    let status = 200;
    let out;
    try {
      out = await route(req);
    } catch (err) {
      if (err instanceof Refusal) {
        status = err.status;
        out = {
          ok: false,
          reason: err.reason,
          message: err.message,
          ...err.extra,
        };
      } else {
        logger.error(req.method, req.url, err?.stack ?? err);
        status = 500;
        out = {
          ok: false,
          reason: "error",
          message: "Something went wrong. Try again in a moment.",
        };
      }
    }
    const json = JSON.stringify(out);
    res.writeHead(status, {
      "content-type": "application/json; charset=utf-8",
      "content-length": Buffer.byteLength(json),
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
    });
    res.end(json);
  });
}

function rules(S) {
  return `${S.perMember} invites per member (no limit for ${S.staffRoleIds.length} staff roles), links last ${S.linkHours}h, wait ${S.waitHours}h (none for "${S.noWaitRoleName}")`;
}

async function check(settings, store) {
  const names = await store.roleNames(settings.serverId);
  if (!names) {
    console.log(`  !!  Server ${settings.serverId} not found`);
    return false;
  }
  const plain = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, "");
  const og = names.some((n) => plain(n) === plain(settings.noWaitRoleName));
  console.log(`  OK  Database and server found`);
  console.log(
    og
      ? `  OK  Role "${settings.noWaitRoleName}" found: no wait for them`
      : `  --  No role called "${settings.noWaitRoleName}" yet. Until there is one, everyone waits.`,
  );
  console.log(`  OK  Rules: ${rules(settings)}`);
  return true;
}

async function main() {
  const settings = loadSettings();
  const store = await new MongoStore({
    url: settings.mongoUrl,
    stoatDb: settings.stoatDb,
    ownDb: settings.ownDb,
  }).connect();

  if (process.argv.includes("--check")) {
    const ok = await check(settings, store);
    await store.close();
    process.exitCode = ok ? 0 : 1;
    return;
  }

  const invites = await new Invites({ settings, store, log }).init();
  const tick = () =>
    invites.tick().catch((err) => log.error("Check failed:", err.stack ?? err));
  await tick();
  setInterval(tick, settings.checkSeconds * 1000).unref();

  const server = makeServer({
    settings,
    invites,
    identify: makeIdentify({ settings, store }),
  });
  server.requestTimeout = 15_000;
  const { paused } = await store.getState();
  server.listen(settings.port, () =>
    log.info(
      `VOF Invites on :${settings.port}, ${paused ? "PAUSED" : "on"}: ${rules(settings)}`,
    ),
  );

  const stop = () => {
    server.close();
    store.close().finally(() => process.exit(0));
  };
  process.on("SIGTERM", stop);
  process.on("SIGINT", stop);
}

if (
  process.argv[1] &&
  realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)
)
  main().catch((err) => {
    log.error(err.stack ?? err);
    process.exit(1);
  });
