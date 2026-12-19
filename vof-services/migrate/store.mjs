// Where the migration bot keeps its records.
//
// Its own records live in the "vof_migrate" database on the Stoat MongoDB:
//   members   one per Telegram user who asked for a code (_id = Telegram user id)
//   allow     Telegram ids / @usernames let in during the "early" wave
//   state     one document (_id "main"): wave, group id, pinned message, ...
// It also touches two Stoat collections in the "revolt" database:
//   account_invites  adds a code per member, reads who used it, drops expired ones
//   server_members   reads only: has a linked member joined the MarkZ server yet?

/** Member states, in order. */
export const STATES = ['issued', 'claimed', 'done', 'expired', 'mismatch'];

const lower = s => String(s ?? '').replace(/^@/, '').toLowerCase();

export class MongoStore {
  constructor({ url, stoatDb = 'revolt', ownDb = 'vof_migrate' }) {
    Object.assign(this, { url, stoatDbName: stoatDb, ownDbName: ownDb });
  }

  async connect() {
    const { MongoClient } = await import('mongodb');
    this.client = new MongoClient(this.url, { serverSelectionTimeoutMS: 10_000 });
    await this.client.connect();
    const own = this.client.db(this.ownDbName);
    const stoat = this.client.db(this.stoatDbName);
    this.members = own.collection('members');
    this.allowCol = own.collection('allow');
    this.stateCol = own.collection('state');
    this.invites = stoat.collection('account_invites');
    this.serverMembers = stoat.collection('server_members');
    await this.members.createIndex({ state: 1 });
    await this.members.createIndex({ tgUsernameLower: 1 });
    await this.members.createIndex({ vofUserId: 1 }, { sparse: true });
    await this.members.createIndex({ codeIssuedAt: 1 });
    return this;
  }

  close() { return this.client?.close(); }

  // ---------------------------------------------------------------- state
  async getState() { return (await this.stateCol.findOne({ _id: 'main' })) ?? {}; }
  async setState(patch) { await this.stateCol.updateOne({ _id: 'main' }, { $set: patch }, { upsert: true }); }

  // -------------------------------------------------------------- members
  get(tgId) { return this.members.findOne({ _id: String(tgId) }); }

  async put(tgId, patch) {
    const set = { ...patch };
    if ('tgUsername' in set) set.tgUsernameLower = lower(set.tgUsername);
    await this.members.updateOne({ _id: String(tgId) }, { $set: set }, { upsert: true });
    return this.get(tgId);
  }

  byUsername(username) { return this.members.findOne({ tgUsernameLower: lower(username) }); }
  byVofUser(userId) { return this.members.findOne({ vofUserId: userId }); }
  inState(state, limit = 500) { return this.members.find({ state }).limit(limit).toArray(); }
  countIssuedSince(t) { return this.members.countDocuments({ codeIssuedAt: { $gte: t } }); }

  async counts() {
    const out = Object.fromEntries(STATES.map(s => [s, 0]));
    for (const r of await this.members.aggregate([{ $group: { _id: '$state', n: { $sum: 1 } } }]).toArray()) {
      if (r._id) out[r._id] = r.n;
    }
    out.waitlist = await this.members.countDocuments({ waitlisted: true });
    return out;
  }

  waitlist(limit = 50) {
    return this.members.find({ waitlisted: true }).sort({ waitlistedAt: 1 }).limit(limit).toArray();
  }

  /** Members who linked a VOF account: [{tgUsername, tgName, vofUserId, staffRole}] */
  linked() {
    return this.members.find({ vofUserId: { $exists: true, $ne: null } },
      { projection: { tgUsername: 1, tgName: 1, vofUserId: 1, staffRole: 1 } }).toArray();
  }

  // ---------------------------------------------------------------- allow
  async allow(keys) { for (const k of keys) await this.allowCol.updateOne({ _id: lower(k) }, { $set: { at: new Date() } }, { upsert: true }); }
  async disallow(keys) { await this.allowCol.deleteMany({ _id: { $in: keys.map(lower) } }); }
  async isAllowed(tgId, username) {
    const keys = [String(tgId)];
    if (username) keys.push(lower(username));
    return (await this.allowCol.countDocuments({ _id: { $in: keys } })) > 0;
  }
  allowCount() { return this.allowCol.countDocuments(); }

  // ---------------------------------------------------------------- Stoat
  async createInvite(code) { await this.invites.insertOne({ _id: code }); }

  /** Map of code -> VOF account id, for the codes someone has signed up with. */
  async claims(codes) {
    const out = new Map();
    if (!codes.length) return out;
    for (const d of await this.invites.find({ _id: { $in: codes }, used: true }).toArray()) {
      if (d.claimed_by) out.set(d._id, d.claimed_by);
    }
    return out;
  }

  /** Remove a code nobody used. False if it was used (or is gone). */
  async dropUnusedInvite(code) {
    const r = await this.invites.deleteOne({ _id: code, used: { $ne: true } });
    return r.deletedCount === 1;
  }

  /** Which of these users are in the server. */
  async inServer(serverId, userIds) {
    if (!userIds.length) return new Set();
    const rows = await this.serverMembers.find({ '_id.server': serverId, '_id.user': { $in: userIds } },
      { projection: { _id: 1 } }).toArray();
    return new Set(rows.map(r => r._id.user));
  }

  async ping() {
    await this.client.db(this.stoatDbName).command({ ping: 1 });
    return this.invites.countDocuments();
  }
}

/** Same as MongoStore, in memory. For tests and dry runs. */
export class MemoryStore {
  constructor() {
    this.state = {};
    this.memberMap = new Map();
    this.allowSet = new Set();
    this.inviteMap = new Map(); // code -> {used, claimed_by}
    this.serverMemberSet = new Set(); // `${server}:${user}`
  }

  async connect() { return this; }
  async close() {}
  async getState() { return structuredClone(this.state); }
  async setState(patch) { Object.assign(this.state, structuredClone(patch)); }
  async get(tgId) { const m = this.memberMap.get(String(tgId)); return m ? structuredClone(m) : null; }

  async put(tgId, patch) {
    const id = String(tgId);
    const m = this.memberMap.get(id) ?? { _id: id };
    Object.assign(m, structuredClone(patch));
    if ('tgUsername' in patch) m.tgUsernameLower = lower(patch.tgUsername);
    this.memberMap.set(id, m);
    return structuredClone(m);
  }

  #find(fn) { for (const m of this.memberMap.values()) if (fn(m)) return structuredClone(m); return null; }
  #all(fn) { return [...this.memberMap.values()].filter(fn).map(m => structuredClone(m)); }
  async byUsername(u) { return u ? this.#find(m => m.tgUsernameLower === lower(u)) : null; }
  async byVofUser(id) { return this.#find(m => m.vofUserId === id); }
  async inState(state, limit = 500) { return this.#all(m => m.state === state).slice(0, limit); }
  async countIssuedSince(t) { return this.#all(m => m.codeIssuedAt >= t).length; }

  async counts() {
    const out = Object.fromEntries(STATES.map(s => [s, 0]));
    for (const m of this.memberMap.values()) if (m.state) out[m.state] = (out[m.state] ?? 0) + 1;
    out.waitlist = this.#all(m => m.waitlisted).length;
    return out;
  }

  async waitlist(limit = 50) {
    return this.#all(m => m.waitlisted).sort((a, b) => a.waitlistedAt - b.waitlistedAt).slice(0, limit);
  }

  async linked() { return this.#all(m => m.vofUserId); }
  async allow(keys) { keys.forEach(k => this.allowSet.add(lower(k))); }
  async disallow(keys) { keys.forEach(k => this.allowSet.delete(lower(k))); }
  async isAllowed(tgId, username) { return this.allowSet.has(String(tgId)) || (!!username && this.allowSet.has(lower(username))); }
  async allowCount() { return this.allowSet.size; }

  async createInvite(code) {
    if (this.inviteMap.has(code)) throw new Error('duplicate key');
    this.inviteMap.set(code, { used: false });
  }

  async claims(codes) {
    const out = new Map();
    for (const c of codes) { const i = this.inviteMap.get(c); if (i?.used && i.claimed_by) out.set(c, i.claimed_by); }
    return out;
  }

  async dropUnusedInvite(code) {
    const i = this.inviteMap.get(code);
    if (!i || i.used) return false;
    this.inviteMap.delete(code);
    return true;
  }

  async inServer(serverId, userIds) { return new Set(userIds.filter(u => this.serverMemberSet.has(`${serverId}:${u}`))); }
  async ping() { return this.inviteMap.size; }

  // test helpers
  signUp(code, accountId) { const i = this.inviteMap.get(code); i.used = true; i.claimed_by = accountId; }
  joinServer(serverId, userId) { this.serverMemberSet.add(`${serverId}:${userId}`); }
}
