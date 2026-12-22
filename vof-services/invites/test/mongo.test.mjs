// Runs the main path against a real MongoDB. Skipped unless MONGO_TEST_URL is set:
//   docker run -d -p 127.0.0.1:27099:27017 mongo:7
//   MONGO_TEST_URL=mongodb://127.0.0.1:27099 npm test
import assert from "node:assert/strict";
import { test } from "node:test";

import { loadSettings } from "../config.mjs";
import { Invites } from "../service.mjs";
import { MongoStore } from "../store.mjs";

const url = process.env.MONGO_TEST_URL;

test(
  "invite, join, stop, pause and expiry on MongoDB",
  { skip: !url },
  async (t) => {
    let now = Date.now();
    const tag = `vof_test_${now}`;
    const settings = loadSettings({});
    const store = await new MongoStore({
      url,
      stoatDb: `${tag}_stoat`,
      ownDb: `${tag}_own`,
    }).connect();
    t.after(async () => {
      await store.client.db(`${tag}_stoat`).dropDatabase();
      await store.client.db(`${tag}_own`).dropDatabase();
      await store.close();
    });
    const invites = await new Invites({
      settings,
      store,
      log: { info() {} },
      now: () => now,
    }).init();

    const member = { id: "M", inServer: true, joinedAt: 0, timeoutUntil: 0 };
    const boss = {
      ...member,
      id: "B",
      privileged: true,
      admin: true,
      staff: true,
    };
    await store.serverMembers.insertOne({
      _id: { server: settings.serverId, user: "M" },
    });
    await store.servers.insertOne({
      _id: settings.serverId,
      roles: { R: { name: "Telegram OG" } },
    });
    await store.serverMembers.updateOne(
      { "_id.user": "M" },
      { $set: { joined_at: 1797912888756, roles: ["R"] } },
    );
    assert.deepEqual(await store.serverMember(settings.serverId, "M"), {
      joinedAt: 1797912888756,
      timeoutUntil: 0,
      roles: [{ id: "R", name: "Telegram OG" }],
    });
    assert.equal(await store.serverMember(settings.serverId, "X"), null);
    const codes = async () =>
      (await store.invites.find().toArray()).map((c) => c._id).sort();

    assert.equal((await invites.overview(member)).reason, "paused");
    await invites.setPaused(boss, false);
    const first = (await invites.create(member)).links[0].code;
    await invites.create(member);
    assert.deepEqual((await codes()).length, 2);

    // What Stoat does at sign-up
    await store.invites.updateOne(
      { _id: first },
      { $set: { used: true, claimed_by: "F" } },
    );
    await assert.rejects(invites.cancel(member, first), /already been used/);
    await invites.tick();
    assert.equal((await codes()).includes(first), false);
    await store.users.insertOne({
      _id: "F",
      username: "pal",
      discriminator: "0001",
      display_name: "Pal",
    });
    await invites.tick();
    assert.equal((await invites.inspect(boss, "F")).invitedBy.id, "M");
    assert.equal(
      (await invites.inspect(boss, "M")).invited[0].username,
      "pal#0001",
    );

    const before = await codes();
    await invites.setPaused(boss, true);
    assert.deepEqual(await codes(), []);
    await invites.setPaused(boss, false);
    assert.deepEqual(await codes(), before);

    now += 49 * 3600_000;
    await invites.tick();
    assert.deepEqual(await codes(), []);
    await invites.create(member);
    await invites.setStopped(boss, "M", true);
    assert.deepEqual(await codes(), []);
    assert.equal((await invites.overview(member)).reason, "stopped");
  },
);
