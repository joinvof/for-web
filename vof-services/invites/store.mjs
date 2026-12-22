// Where VOF Invites keeps its records.
//
// Its own records live in the "vof_invites" database on the Stoat MongoDB:
//   links    one per invite link (_id = the code): who made it, who used it
//   members  members whose invites an admin has stopped (_id = VOF user id)
//   state    one document (_id "main"): is the whole feature paused?
// It also touches these Stoat collections in the "revolt" database:
//   account_invites  adds a code per link, sees who used it, removes dead ones
//   users            reads only: names, and whether sign-up was finished
//   server_members   reads only: roles, join date, who is still in the server
//   servers          reads only: role names

/** Links that count towards a member's total. */
export const COUNTED = ["open", "claimed", "joined"];

export class MongoStore {
  constructor({ url, stoatDb = "revolt", ownDb = "vof_invites" }) {
    Object.assign(this, { url, stoatDbName: stoatDb, ownDbName: ownDb });
  }

  async connect() {
    const { MongoClient } = await import("mongodb");
    this.client = new MongoClient(this.url, {
      serverSelectionTimeoutMS: 10_000,
    });
    await this.client.connect();
    const own = this.client.db(this.ownDbName);
    const stoat = this.client.db(this.stoatDbName);
    this.linkCol = own.collection("links");
    this.memberCol = own.collection("members");
    this.stateCol = own.collection("state");
    this.invites = stoat.collection("account_invites");
    this.users = stoat.collection("users");
    this.servers = stoat.collection("servers");
    this.serverMembers = stoat.collection("server_members");
    await this.linkCol.createIndex({ by: 1, createdAt: -1 });
    await this.linkCol.createIndex({ state: 1 });
    await this.linkCol.createIndex({ friendId: 1 }, { sparse: true });
    return this;
  }

  close() {
    return this.client?.close();
  }

  // ---------------------------------------------------------- own records
  async getState() {
    return (await this.stateCol.findOne({ _id: "main" })) ?? {};
  }
  async setState(patch) {
    await this.stateCol.updateOne(
      { _id: "main" },
      { $set: patch },
      { upsert: true },
    );
  }

  async getMember(id) {
    return (await this.memberCol.findOne({ _id: id })) ?? {};
  }
  async setMember(id, patch) {
    await this.memberCol.updateOne(
      { _id: id },
      { $set: patch },
      { upsert: true },
    );
  }

  async addLink(link) {
    await this.linkCol.insertOne({ ...link });
  }
  async setLink(code, patch) {
    await this.linkCol.updateOne({ _id: code }, { $set: patch });
  }
  async removeLink(code) {
    await this.linkCol.deleteOne({ _id: code });
  }
  getLink(code) {
    return this.linkCol.findOne({ _id: code });
  }
  linksBy(userId) {
    return this.linkCol.find({ by: userId }).sort({ createdAt: -1 }).toArray();
  }
  linkOfFriend(friendId) {
    return this.linkCol.findOne({ friendId, reused: { $ne: true } });
  }
  linksInState(states) {
    return this.linkCol.find({ state: { $in: states } }).toArray();
  }
  /** Ended links someone may still have been signing up with. */
  endedSince(t) {
    return this.linkCol
      .find({
        state: { $in: ["expired", "cancelled"] },
        friendId: { $exists: false },
        endedAt: { $gte: t },
      })
      .toArray();
  }
  /** Links that ran out while the friend was still finishing sign-up. */
  unfinishedSince(t) {
    return this.linkCol
      .find({
        state: { $in: ["expired", "cancelled"] },
        friendId: { $exists: true },
        reused: { $ne: true },
        claimedAt: { $gte: t },
      })
      .toArray();
  }

  // ---------------------------------------------------------------- Stoat
  async openCode(code) {
    await this.invites.insertOne({ _id: code });
  }

  /** Put a code back if it isn't there. */
  async restoreCode(code) {
    await this.invites.updateOne(
      { _id: code },
      { $setOnInsert: { _id: code } },
      { upsert: true },
    );
  }

  /** Remove a code nobody has used: "dropped", "used" or "missing". */
  async dropUnusedCode(code) {
    const r = await this.invites.deleteOne({ _id: code, used: { $ne: true } });
    if (r.deletedCount) return "dropped";
    return (await this.invites.findOne({ _id: code })) ? "used" : "missing";
  }

  async dropCode(code) {
    await this.invites.deleteOne({ _id: code });
  }

  /** Map of code -> VOF account id, for the codes someone has signed up with. */
  async claims(codes) {
    if (!codes.length) return new Map();
    const rows = await this.invites
      .find({ _id: { $in: codes }, used: true })
      .toArray();
    return new Map(
      rows.filter((r) => r.claimed_by).map((r) => [r._id, r.claimed_by]),
    );
  }

  /** Map of user id -> name. Someone who hasn't finished sign-up isn't in it. */
  async names(ids) {
    if (!ids.length) return new Map();
    const rows = await this.users
      .find(
        { _id: { $in: ids } },
        { projection: { username: 1, discriminator: 1, display_name: 1 } },
      )
      .toArray();
    return new Map(
      rows.map((u) => [
        u._id,
        {
          username: `${u.username}#${u.discriminator}`,
          name: u.display_name || u.username,
        },
      ]),
    );
  }

  async inServer(serverId, ids) {
    if (!ids.length) return new Set();
    const rows = await this.serverMembers
      .find(
        { "_id.server": serverId, "_id.user": { $in: ids } },
        { projection: { _id: 1 } },
      )
      .toArray();
    return new Set(rows.map((r) => r._id.user));
  }

  /**
   * A server member with the names of their roles, or null. Read here rather
   * than from the API, which allows each member only 5 server lookups per 10
   * seconds, shared with everything else their app does.
   */
  async serverMember(serverId, userId) {
    const [member, server] = await Promise.all([
      this.serverMembers.findOne({
        "_id.server": serverId,
        "_id.user": userId,
      }),
      this.servers.findOne({ _id: serverId }, { projection: { roles: 1 } }),
    ]);
    if (!member) return null;
    return {
      // milliseconds in Stoat v0.16.5; new Date() also takes text and dates
      joinedAt: +new Date(member.joined_at ?? NaN) || 0,
      timeoutUntil: +new Date(member.timeout ?? 0) || 0,
      roles: (member.roles ?? []).map((id) => ({
        id,
        name: server?.roles?.[id]?.name ?? "",
      })),
    };
  }

  async roleNames(serverId) {
    const s = await this.servers.findOne(
      { _id: serverId },
      { projection: { roles: 1 } },
    );
    return s && Object.values(s.roles ?? {}).map((r) => r.name);
  }
}

/** Same as MongoStore, in memory. For tests. */
export class MemoryStore {
  constructor() {
    this.state = {};
    this.links = new Map();
    this.members = new Map();
    this.codes = new Map(); // account_invites
    this.users = new Map();
    this.present = new Set(); // user ids in the server
    this.serverMemberMap = new Map(); // user id -> what serverMember() gives
  }

  #all(fn) {
    return [...this.links.values()].filter(fn).map((l) => ({ ...l }));
  }

  async getState() {
    return { ...this.state };
  }
  async setState(patch) {
    Object.assign(this.state, patch);
  }
  async getMember(id) {
    return { ...this.members.get(id) };
  }
  async setMember(id, patch) {
    this.members.set(id, { ...this.members.get(id), ...patch });
  }
  async addLink(link) {
    if (this.links.has(link._id)) throw new Error("duplicate key");
    this.links.set(link._id, { ...link });
  }
  async setLink(code, patch) {
    Object.assign(this.links.get(code), patch);
  }
  async removeLink(code) {
    this.links.delete(code);
  }
  async getLink(code) {
    const l = this.links.get(code);
    return l ? { ...l } : null;
  }
  async linksBy(id) {
    return this.#all((l) => l.by === id).sort(
      (a, b) => b.createdAt - a.createdAt,
    );
  }
  async linkOfFriend(id) {
    return this.#all((l) => l.friendId === id && !l.reused)[0] ?? null;
  }
  async linksInState(states) {
    return this.#all((l) => states.includes(l.state));
  }
  async endedSince(t) {
    return this.#all(
      (l) =>
        ["expired", "cancelled"].includes(l.state) &&
        !l.friendId &&
        l.endedAt >= t,
    );
  }
  async unfinishedSince(t) {
    return this.#all(
      (l) =>
        ["expired", "cancelled"].includes(l.state) &&
        l.friendId &&
        !l.reused &&
        l.claimedAt >= t,
    );
  }
  async openCode(code) {
    if (this.codes.has(code)) throw new Error("duplicate key");
    this.codes.set(code, {});
  }
  async restoreCode(code) {
    if (!this.codes.has(code)) this.codes.set(code, {});
  }
  async dropUnusedCode(code) {
    const c = this.codes.get(code);
    if (!c) return "missing";
    if (c.used) return "used";
    this.codes.delete(code);
    return "dropped";
  }
  async dropCode(code) {
    this.codes.delete(code);
  }
  async claims(codes) {
    return new Map(
      codes
        .filter((c) => this.codes.get(c)?.claimed_by)
        .map((c) => [c, this.codes.get(c).claimed_by]),
    );
  }
  async names(ids) {
    return new Map(
      ids.filter((i) => this.users.has(i)).map((i) => [i, this.users.get(i)]),
    );
  }
  async serverMember(_serverId, id) {
    return this.serverMemberMap.get(id) ?? null;
  }
  async inServer(_serverId, ids) {
    return new Set(ids.filter((i) => this.present.has(i)));
  }

  // test helper: what Stoat does when an account is made with a code
  signUp(code, accountId) {
    this.codes.set(code, { used: true, claimed_by: accountId });
  }
}
