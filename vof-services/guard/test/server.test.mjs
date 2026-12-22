import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir } from "node:fs/promises";
import http from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";

// Fake Stoat API: tokens "staff", "verified", "member" map to users.
const users = {
  staff: { _id: "U_STAFF", username: "Jen" },
  verified: { _id: "U_VER", username: "Val" },
  member: { _id: "U_MEM", username: "Max" },
  admin: { _id: "U_ADMIN", username: "Jeremy", privileged: true },
};
const roles = {
  U_STAFF: ["R_MOD"],
  U_VER: ["R_VERIFIED"],
  U_MEM: [],
  U_STAFF2: ["R_MOD"],
  U_ADMIN: [],
};
const forwarded = [];
let joinReplies = []; // statuses for the next server joins (default 200)

const api = http.createServer((req, res) => {
  const token = req.headers["x-session-token"];
  const me = users[token];
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", () => {
    const send = (s, o) => {
      res.writeHead(s, { "content-type": "application/json" });
      res.end(JSON.stringify(o));
    };
    if (req.method === "GET" && req.url === "/reserved-names")
      return send(200, {
        names: [
          { name: "DinarDan", owner: "U_DAN" },
          { name: "Treebeard", owner: "" },
        ],
      });
    if (req.method === "GET" && req.url === "/auth/account/")
      return token === "newdan"
        ? send(200, { _id: "U_DAN" })
        : me
          ? send(200, { _id: me._id })
          : send(401, { type: "NotAuthenticated" });
    if (req.method === "POST" && req.url === "/auth/account/create") {
      const j = JSON.parse(body || "{}");
      return j.email === "bad@x.io"
        ? send(400, { type: "IncorrectData" })
        : send(204, {});
    }
    if (req.method === "GET" && req.url === "/users/@me")
      return me ? send(200, me) : send(401, { type: "NotAuthenticated" });
    let m = /^\/servers\/S1\/members\/(\w+)$/.exec(req.url);
    if (req.method === "GET" && m)
      return roles[m[1]]
        ? send(200, { roles: roles[m[1]] })
        : send(404, { type: "NotFound" });
    m = /^\/users\/(\w+)$/.exec(req.url);
    if (req.method === "GET" && m)
      return send(200, {
        _id: m[1],
        privileged: m[1] === "U_ADMIN",
        relationship: m[1] === "U_ASKER" ? "Incoming" : "None",
      });
    forwarded.push({
      method: req.method,
      url: req.url,
      body,
      ip: req.headers["x-forwarded-for"],
      bot: req.headers["x-bot-token"],
      session: token,
    });
    if (req.url === "/onboard/complete")
      return send(200, { _id: token === "newdan" ? "U_DAN" : me?._id });
    if (req.url === "/invites/HOME")
      return send(joinReplies.shift() ?? 200, {});
    if (req.url === "/auth/session/login")
      return send(200, {
        result: "Success",
        user_id: "U_MEM",
        token: "SECRET",
      });
    send(200, { ok: true });
  });
});

let guard, base, logDir;
before(async () => {
  await new Promise((r) => api.listen(0, r));
  logDir = await mkdtemp(join(tmpdir(), "guard-"));
  Object.assign(process.env, {
    UPSTREAM: `http://127.0.0.1:${api.address().port}`,
    VOF_SERVER_ID: "S1",
    STAFF_ROLE_IDS: "R_MOD",
    VERIFIED_ROLE_ID: "R_VERIFIED",
    UPLOAD_CHANNEL_IDS: "C_BUGS, C_OTHER",
    LOG_DIR: join(logDir, "logs"),
    RESERVED_NAMES_URL: `http://127.0.0.1:${api.address().port}/reserved-names`,
    AUTO_JOIN_INVITE: "HOME",
    STATUS_BOT_TOKEN: "BOTSECRET",
    PORT: "0",
  });
  const mod = await import("../server.mjs");
  guard = mod.start();
  await new Promise((r) => guard.once("listening", r));
  base = `http://127.0.0.1:${guard.address().port}`;
});
after(() => {
  guard.close();
  api.close();
});

const call = (method, path, token, json) =>
  fetch(base + path, {
    method,
    headers: {
      "content-type": "application/json",
      ...(token ? { "x-session-token": token } : {}),
      "x-forwarded-for": "203.0.113.9",
    },
    body: json ? JSON.stringify(json) : undefined,
  }).then(async (r) => ({ status: r.status, body: await r.json() }));

test("member cannot take a staff display name, staff can", async () => {
  const r = await call("PATCH", "/users/@me", "member", {
    display_name: "MarkZ",
  });
  assert.equal(r.status, 403);
  assert.equal(r.body.type, "VofBlocked");
  assert.equal(
    (await call("PATCH", "/users/@me", "staff", { display_name: "Mod Jen" }))
      .status,
    200,
  );
  assert.equal(
    (await call("PATCH", "/users/@me", "member", { display_name: "Max" }))
      .status,
    200,
  );
});

test("nicknames and usernames are checked", async () => {
  assert.equal(
    (
      await call("PATCH", "/servers/S1/members/U_MEM", "member", {
        nickname: "VOF Admin",
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await call("PATCH", "/users/@me/username", "member", {
        username: "markz",
        password: "x",
      })
    ).status,
    403,
  );
  assert.equal(
    (await call("POST", "/onboard/complete", "member", { username: "M4rkZ" }))
      .status,
    403,
  );
  assert.equal(
    (
      await call("PATCH", "/users/@me/username", "admin", {
        username: "MarkZ",
        password: "x",
      })
    ).status,
    200,
  );
});

test("links and uploads need Verified", async () => {
  assert.equal(
    (
      await call("POST", "/channels/C1/messages", "member", {
        content: "go to dinar-cash.com",
      })
    ).body.reason,
    "links",
  );
  assert.equal(
    (
      await call("POST", "/channels/C1/messages", "member", {
        content: "hi",
        attachments: ["A"],
      })
    ).body.reason,
    "uploads",
  );
  assert.equal(
    (
      await call("PATCH", "/channels/C1/messages/M1", "member", {
        content: "https://x.io",
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await call("POST", "/channels/C1/messages", "member", {
        content: "hello all",
      })
    ).status,
    200,
  );
  assert.equal(
    (
      await call("POST", "/channels/C1/messages", "verified", {
        content: "https://x.io",
        attachments: ["A"],
      })
    ).status,
    200,
  );
});

test("upload channels take files from anyone, but not links", async () => {
  const send = (channel, content) =>
    call("POST", `/channels/${channel}/messages`, "member", {
      content,
      attachments: ["A"],
    });
  assert.equal((await send("C_BUGS", "screenshot")).status, 200);
  assert.equal((await send("C_BUGS", "https://x.io")).body.reason, "links");
  assert.equal((await send("C1", "screenshot")).body.reason, "uploads");
});

test("masquerade is staff only", async () => {
  assert.equal(
    (
      await call("POST", "/channels/C1/messages", "verified", {
        content: "hi",
        masquerade: { name: "MarkZ" },
      })
    ).body.reason,
    "masquerade",
  );
  assert.equal(
    (
      await call("POST", "/channels/C1/messages", "staff", {
        content: "hi",
        masquerade: { name: "VOF" },
      })
    ).status,
    200,
  );
});

test("friend requests need Verified, accepting is fine", async () => {
  assert.equal(
    (await call("POST", "/users/friend", "member", { username: "Jen#1234" }))
      .body.reason,
    "friends",
  );
  assert.equal(
    (await call("PUT", "/users/U_OTHER/friend", "member")).status,
    403,
  );
  assert.equal(
    (await call("PUT", "/users/U_ASKER/friend", "member")).status,
    200,
  );
  assert.equal(
    (await call("POST", "/users/friend", "verified", { username: "Jen#1234" }))
      .status,
    200,
  );
});

test("profile pictures need Verified, removing is fine", async () => {
  assert.equal(
    (await call("PATCH", "/users/@me", "member", { avatar: "A1" })).body.reason,
    "avatars",
  );
  assert.equal(
    (await call("PATCH", "/users/@me", "member", { remove: ["Avatar"] }))
      .status,
    200,
  );
  assert.equal(
    (await call("PATCH", "/users/@me", "verified", { avatar: "A1" })).status,
    200,
  );
});

test("logins are recorded without passwords or tokens", async () => {
  const r = await call("POST", "/auth/session/login", null, {
    email: "a@b.c",
    password: "hunter2",
  });
  assert.equal(r.body.token, "SECRET");
  const files = await readdir(join(logDir, "logs"));
  const text = (
    await Promise.all(
      files.map((f) => readFile(join(logDir, "logs", f), "utf8")),
    )
  ).join("");
  assert.match(text, /"event":"login","user_id":"U_MEM","ip":"203.0.113.9"/);
  assert.doesNotMatch(text, /hunter2|SECRET/);
  assert.match(text, /"event":"blocked","reason":"links"/);
  assert.equal(forwarded.at(-1).ip, "203.0.113.9");
});

test("an invite code makes one account only", async () => {
  const make = (email, invite) =>
    fetch(base + "/auth/account/create", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email, password: "pw", invite }),
    });
  // A failed sign-up doesn't use the code up.
  assert.equal((await make("bad@x.io", "VOF-AAAA-BBBB")).status, 400);
  assert.equal((await make("a@x.io", "VOF-AAAA-BBBB")).status, 204);
  const again = await make("b@x.io", "VOF-AAAA-BBBB");
  assert.equal(again.status, 403);
  assert.equal((await again.json()).reason, "invite_used");
  assert.equal((await make("c@x.io", "VOF-CCCC-DDDD")).status, 204);
  const saved = await readFile(join(logDir, "used-invites.txt"), "utf8");
  assert.match(saved, /VOF-AAAA-BBBB/);
});

test("a moved member's Telegram name is theirs alone", async () => {
  // Someone else can't take it, in any spelling.
  const r = await call("PATCH", "/users/@me", "member", {
    display_name: "Dinar Dan",
  });
  assert.equal(r.status, 403);
  assert.equal(r.body.reason, "member_name");
  assert.equal(
    (
      await call("POST", "/onboard/complete", "member", {
        username: "D1narDan",
      })
    ).status,
    403,
  );
  // The owner can.
  assert.equal(
    (
      await call("POST", "/onboard/complete", "newdan", {
        username: "DinarDan",
      })
    ).status,
    200,
  );
  // A staff name not yet claimed is blocked for members, fine for staff.
  assert.equal(
    (await call("PATCH", "/users/@me", "member", { display_name: "treebeard" }))
      .status,
    403,
  );
  assert.equal(
    (await call("PATCH", "/users/@me", "staff", { display_name: "Treebeard" }))
      .status,
    200,
  );
  // Names that merely contain it are fine.
  assert.equal(
    (await call("PATCH", "/users/@me", "member", { display_name: "Dan" }))
      .status,
    200,
  );
});

test("a new member is put in the community server at sign-up", async () => {
  const joins = () => forwarded.filter((f) => f.url === "/invites/HOME");
  const onboard = (username) =>
    call("POST", "/onboard/complete", "member", { username });

  // Joined, with the member's address, by the time sign-up is answered.
  let before = joins().length;
  assert.equal((await onboard("Sunny")).status, 200);
  assert.equal(joins().length, before + 1);
  assert.equal(joins().at(-1).method, "POST");
  assert.equal(joins().at(-1).ip, "203.0.113.9");

  // A refused name doesn't join anything.
  before = joins().length;
  assert.equal((await onboard("MarkZ")).status, 403);
  assert.equal(joins().length, before);

  // A brief API error is retried once.
  before = joins().length;
  joinReplies = [503];
  assert.equal((await onboard("Sunny")).status, 200);
  assert.equal(joins().length, before + 2);

  // A deleted invite is recorded, and sign-up still works.
  before = joins().length;
  joinReplies = [404];
  assert.equal((await onboard("Sunny")).status, 200);
  assert.equal(joins().length, before + 1);
  const files = await readdir(join(logDir, "logs"));
  const text = await readFile(join(logDir, "logs", files.at(-1)), "utf8");
  assert.match(text, /"event":"auto_join"/);
  assert.match(text, /"event":"auto_join_failed","user_id":[^\n]*"status":404/);
});

test("moderators can remove a member's status, and nothing else", async () => {
  const wipe = { remove: ["StatusText"] };
  forwarded.length = 0;

  let r = await call("PATCH", "/users/U_MEM", "staff", wipe);
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, { _id: "U_MEM" });
  assert.equal(forwarded.length, 1);
  assert.equal(forwarded[0].bot, "BOTSECRET");
  assert.equal(forwarded[0].session, undefined);
  assert.deepEqual(JSON.parse(forwarded[0].body), wipe);

  // staff, admins and people outside the server are off limits
  for (const id of ["U_STAFF2", "U_ADMIN", "U_STRANGER"]) {
    r = await call("PATCH", `/users/${id}`, "staff", wipe);
    assert.equal(r.status, 403, id);
  }
  assert.equal(forwarded.length, 1);

  // any other edit, or anyone else asking, never uses the bot
  for (const [who, id, body] of [
    ["staff", "U_MEM", { remove: ["StatusText", "Avatar"] }],
    ["staff", "U_MEM", { ...wipe, display_name: "Bob" }],
    ["staff", "U_MEM", { status: { text: "hi" } }],
    ["staff", "@me", wipe],
    ["staff", "U_STAFF", wipe],
    ["member", "U_VER", wipe],
    ["verified", "U_MEM", wipe],
    ["admin", "U_MEM", wipe],
  ]) {
    forwarded.length = 0;
    await call("PATCH", `/users/${id}`, who, body);
    assert.equal(forwarded.length, 1);
    assert.equal(forwarded[0].bot, undefined, `${who} ${id}`);
  }
});

test("only instance admins can create bots, not moderators", async () => {
  for (const who of ["member", "verified", "staff"])
    assert.equal(
      (await call("POST", "/bots/create", who, { name: "Helper" })).status,
      403,
      who,
    );
  assert.equal(
    (await call("POST", "/bots/create", "admin", { name: "Helper" })).status,
    200,
  );
});
