import assert from "node:assert/strict";
import { test } from "node:test";

import { loadSettings } from "../config.mjs";
import { makeIdentify } from "../identity.mjs";
import { makeServer } from "../main.mjs";
import { Invites } from "../service.mjs";
import { MemoryStore } from "../store.mjs";

const HOUR = 3600_000;
const T0 = Date.UTC(2026, 11, 22, 15, 0);
const CROCK = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
let n = 0;
function ulid(ms) {
  let s = "";
  for (let i = 0; i < 10; i++) {
    s = CROCK[ms % 32] + s;
    ms = Math.floor(ms / 32);
  }
  return s + String(++n).padStart(16, "0");
}

async function setup({ env = {}, on = true } = {}) {
  let now = T0;
  const store = new MemoryStore();
  const invites = await new Invites({
    settings: loadSettings(env),
    store,
    log: { info() {}, error() {} },
    now: () => now,
  }).init();
  const person = (extra = {}) => {
    const id = ulid(T0 - 1000 * HOUR);
    store.present.add(id);
    store.users.set(id, { username: `${id}#0001`, name: `name-${id}` });
    return {
      id,
      privileged: false,
      admin: false,
      staff: false,
      inServer: true,
      noWait: false,
      joinedAt: T0 - 100 * HOUR,
      timeoutUntil: 0,
      ...extra,
    };
  };
  const boss = person({ privileged: true, admin: true, staff: true });
  if (on) await invites.setPaused(boss, false);
  return {
    store,
    invites,
    person,
    boss,
    later: (h) => (now += h * HOUR),
    now: () => now,
    /** The friend makes an account (and, unless told not to, finishes). */
    signUp: (code, { finish = true, id = ulid(now) } = {}) => {
      store.signUp(code, id);
      if (finish) store.users.set(id, { username: "pal#1", name: "Pal" });
      return id;
    },
  };
}
const refused = (reason) => (err) => err.reason === reason;

test("a new install is paused until a platform admin turns it on", async () => {
  const { invites, person, boss } = await setup({ on: false });
  const m = person();
  assert.equal((await invites.overview(m)).reason, "paused");
  await assert.rejects(invites.create(m), refused("paused"));
  assert.throws(() => invites.setPaused(m, false), refused("admins"));
  const serverAdmin = person({ admin: true, staff: true });
  assert.throws(() => invites.setPaused(serverAdmin, false), refused("admins"));
  await invites.setPaused(boss, false);
  assert.equal((await invites.create(m)).left, 2);
});

test("three invites in total, even when clicked all at once", async () => {
  const { invites, store, person } = await setup();
  const m = person();
  const r = await Promise.allSettled(
    Array.from({ length: 6 }, () => invites.create(m)),
  );
  assert.equal(r.filter((x) => x.status === "fulfilled").length, 3);
  assert.equal(store.codes.size, 3);
  assert.equal((await invites.overview(m)).reason, "none_left");
});

test("the limit, link life and wait come from settings", async () => {
  const { invites, person } = await setup({
    env: { INVITES_PER_MEMBER: "1", LINK_HOURS: "5", WAIT_HOURS: "2" },
  });
  const v = await invites.create(person({ joinedAt: T0 - 3 * HOUR }));
  assert.equal(v.left, 0);
  assert.equal(v.links[0].expiresAt, T0 + 5 * HOUR);
  await assert.rejects(
    invites.create(person({ joinedAt: T0 - HOUR })),
    refused("wait"),
  );
});

test("moderators and admins have no limit and no wait", async () => {
  const { invites, person, boss } = await setup();
  const mod = person({ staff: true, joinedAt: T0 });
  for (let i = 0; i < 15; i++) await invites.create(mod);
  const v = await invites.overview(mod);
  assert.equal(v.unlimited, true);
  assert.equal(v.canInvite, true);
  assert.equal(v.links.length, 15);
  // but the main switch and a stop still apply
  await invites.setStopped(boss, mod.id, true);
  await assert.rejects(invites.create(mod), refused("stopped"));
  await invites.setPaused(boss, true);
  await assert.rejects(
    invites.create(person({ staff: true })),
    refused("paused"),
  );
});

test("new members wait 24 hours, Telegram OGs don't", async () => {
  const { invites, person, later } = await setup();
  const fresh = person({ joinedAt: T0 });
  await assert.rejects(
    invites.create(fresh),
    (e) => e.reason === "wait" && e.extra.opensAt === T0 + 24 * HOUR,
  );
  await invites.create(person({ joinedAt: T0, noWait: true }));
  later(24);
  await invites.create(fresh);
});

test("people outside the server or in a timeout can't invite", async () => {
  const { invites, person } = await setup();
  await assert.rejects(
    invites.create(person({ inServer: false })),
    refused("not_member"),
  );
  await assert.rejects(
    invites.create(person({ timeoutUntil: T0 + HOUR })),
    refused("timeout"),
  );
});

test("a friend who joins is recorded and the code stops existing", async () => {
  const { invites, store, person, signUp, boss } = await setup();
  const m = person();
  const code = (await invites.create(m)).links[0].code;
  const friend = signUp(code);
  await invites.tick();
  assert.equal(store.codes.has(code), false);
  const v = await invites.overview(m);
  assert.equal(v.links[0].state, "joined");
  assert.equal(v.links[0].friend, "Pal");
  assert.equal(v.left, 2);
  assert.equal((await invites.inspect(boss, friend)).invitedBy.id, m.id);
  assert.equal((await invites.inspect(boss, m.id)).invited[0].id, friend);
  await assert.rejects(invites.inspect(m, friend), refused("admins"));
});

test("an unused link runs out after 48 hours and the invite comes back", async () => {
  const { invites, store, person, later } = await setup();
  const m = person();
  await invites.create(m);
  later(47.9);
  await invites.tick();
  assert.equal(store.codes.size, 1);
  later(0.2);
  await invites.tick();
  assert.equal(store.codes.size, 0);
  assert.equal((await invites.overview(m)).left, 3);
});

test("an email that already had an account looks like an unfinished sign-up", async () => {
  const { invites, person, signUp, later, boss } = await setup();
  const [a, b] = [person(), person()];
  const old = person().id;
  signUp((await invites.create(a)).links[0].code, { id: old });
  signUp((await invites.create(b)).links[0].code, { finish: false });
  const strip = (v) => ({ ...v, links: v.links.map((l) => l.state) });
  for (const h of [0, 30, 30]) {
    later(h);
    await invites.tick();
    assert.deepEqual(
      strip(await invites.overview(a)),
      strip(await invites.overview(b)),
    );
  }
  assert.equal((await invites.overview(a)).left, 3);
  // and nobody is recorded as having invited the old account
  assert.equal((await invites.inspect(boss, old)).invitedBy, null);
});

test("a friend who finishes late is still recorded", async () => {
  const { invites, store, person, signUp, later } = await setup();
  const m = person();
  const id = signUp((await invites.create(m)).links[0].code, { finish: false });
  await invites.tick();
  later(72);
  await invites.tick();
  assert.equal((await invites.overview(m)).left, 3);
  store.users.set(id, { username: "late#1", name: "Late" });
  await invites.tick();
  assert.equal((await invites.overview(m)).links[0].friend, "Late");
});

test("cancelling gives the invite back, but not once it's used", async () => {
  const { invites, store, person, signUp } = await setup();
  const m = person();
  const code = (await invites.create(m)).links[0].code;
  await assert.rejects(invites.cancel(person(), code), refused("not_found"));
  assert.equal((await invites.cancel(m, code)).left, 3);
  assert.equal(store.codes.size, 0);
  const used = (await invites.create(m)).links[0].code;
  signUp(used);
  await assert.rejects(invites.cancel(m, used), refused("used"));
});

test("make and cancel can't be repeated forever", async () => {
  const { invites, person, later } = await setup();
  const m = person();
  for (let i = 0; i < 10; i++)
    await invites.cancel(m, (await invites.create(m)).links[0].code);
  await assert.rejects(invites.create(m), refused("too_many"));
  later(24.1);
  await invites.create(m);
});

test("pausing makes sent links stop working until it's lifted", async () => {
  const { invites, store, person, boss, later, signUp } = await setup();
  const m = person();
  const used = (await invites.create(m)).links[0].code;
  await invites.create(m);
  later(40);
  const third = (await invites.create(m)).links[0].code;
  signUp(used); // just before the pause
  await invites.setPaused(boss, true);
  assert.equal(store.codes.size, 0);
  assert.equal((await invites.overview(m)).links[0].state, "on_hold");
  await invites.tick();
  assert.equal(store.codes.size, 0);
  later(20); // the second link runs out while paused
  await invites.setPaused(boss, false);
  await invites.tick();
  assert.deepEqual([...store.codes.keys()], [third]);
  assert.equal((await invites.overview(m)).links.length, 2);
});

test("a link can be cancelled while paused and stays dead", async () => {
  const { invites, store, person, boss } = await setup();
  const m = person();
  const code = (await invites.create(m)).links[0].code;
  await invites.setPaused(boss, true);
  await invites.cancel(m, code);
  await invites.setPaused(boss, false);
  await invites.tick();
  assert.equal(store.codes.size, 0);
});

test("an admin can stop one member and allow them again", async () => {
  const { invites, store, person } = await setup();
  const [m, other] = [person(), person()];
  const admin = person({ admin: true, staff: true });
  await invites.create(m);
  await invites.create(other);
  assert.throws(
    () => invites.setStopped(person({ staff: true }), m.id, true),
    refused("admins"),
  );
  const v = await invites.setStopped(admin, m.id, true);
  assert.equal(v.stopped, true);
  assert.equal(v.stoppedBy.id, admin.id);
  assert.equal(store.codes.size, 1);
  await assert.rejects(invites.create(m), refused("stopped"));
  await invites.setStopped(admin, m.id, false);
  await invites.create(m);
});

test("links of someone who leaves or is banned stop working", async () => {
  const { invites, store, person } = await setup();
  const m = person();
  await invites.create(m);
  store.present.delete(m.id);
  await invites.tick();
  assert.equal(store.codes.size, 0);
});

test("nothing is left behind if Stoat's database refuses the code", async () => {
  const { invites, store, person } = await setup();
  const m = person();
  store.openCode = async () => {
    throw new Error("down");
  };
  await assert.rejects(invites.create(m), /down/);
  assert.equal(store.links.size, 0);
});

test("identity comes from the member's own session and current roles", async () => {
  const settings = loadSettings({
    STAFF_ROLE_IDS: "R_MOD,R_ADMIN",
    ADMIN_ROLE_IDS: "R_ADMIN",
  });
  const store = new MemoryStore();
  const id = ulid(T0);
  const role = (...roles) =>
    store.serverMemberMap.set(id, { joinedAt: T0, timeoutUntil: 0, roles });
  const identify = makeIdentify({
    settings,
    store,
    fetchImpl: async (_url, { headers }) =>
      headers["x-session-token"] === "good"
        ? { ok: true, status: 200, json: async () => ({ _id: id }) }
        : { status: headers["x-session-token"] === "busy" ? 429 : 401 },
  });
  assert.equal(await identify(""), null);
  assert.equal(await identify("bad"), null);
  await assert.rejects(identify("busy"), refused("unavailable"));
  assert.equal((await identify("good")).inServer, false);
  role({ id: "R1", name: "🏅 Telegram OG" });
  let who = await identify("good");
  assert.deepEqual([who.noWait, who.staff, who.joinedAt], [true, false, T0]);
  role({ id: "R_MOD", name: "Mod" });
  who = await identify("good");
  assert.deepEqual([who.staff, who.admin, who.noWait], [true, false, false]);
  role({ id: "R_ADMIN", name: "Admin" });
  assert.equal((await identify("good")).admin, true);
});

test("the web address answers, refuses strangers and checks input", async (t) => {
  const { invites, person, boss } = await setup();
  const m = person();
  const people = { m, boss };
  const server = makeServer({
    settings: loadSettings({}),
    invites,
    identify: async (token) => people[token] ?? null,
  });
  await new Promise((r) => server.listen(0, r));
  t.after(() => server.close());
  const call = async (method, path, token, body) => {
    const res = await fetch(
      `http://127.0.0.1:${server.address().port}/vof-invites${path}`,
      {
        method,
        headers: token ? { "x-session-token": token } : {},
        body: body && JSON.stringify(body),
      },
    );
    return [res.status, await res.json()];
  };
  assert.equal((await call("GET", "/health"))[0], 200);
  assert.equal((await call("GET", "/status"))[1].on, true);
  assert.equal((await call("GET", "/me"))[1].reason, "signed_out");
  const [status, made] = await call("POST", "/create", "m");
  assert.equal(status, 200);
  assert.match(
    made.links[0].url,
    /^https:\/\/chat\.joinvof\.com\/login\/create\/VOF-/,
  );
  assert.equal((await call("GET", "/create", "m"))[0], 404);
  assert.equal((await call("GET", `/member/${m.id}`, "m"))[0], 403);
  assert.equal((await call("GET", "/member/nope", "boss"))[0], 400);
  assert.equal((await call("GET", `/member/${m.id}`, "boss"))[1].open, 1);
  assert.equal(
    (await call("POST", `/member/${m.id}`, "boss", { stopped: "yes" }))[0],
    400,
  );
  assert.equal((await call("POST", "/pause", "m", { paused: true }))[0], 403);
  assert.equal(
    (await call("POST", "/pause", "boss", { paused: true }))[1].paused,
    true,
  );
  assert.equal((await call("POST", "/create", "m"))[1].reason, "paused");
});
