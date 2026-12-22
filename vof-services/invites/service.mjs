// The rules of "Invite a friend": who may invite, how many, and what happens
// to each link. A link is a one-use Stoat sign-up code.
//
// A link is always in one of these states:
//   open       waiting for a friend
//   claimed    someone made an account with it but hasn't finished signing up
//   joined     the friend is on VOF
//   expired    ran out (the member gets that invite back)
//   cancelled  cancelled by the member, an admin, or because they left
//
// Changes run one at a time (see #serial), so two quick clicks can't make more
// links than allowed and a pause can't miss a link being made. That relies on
// running a single copy of this service.

import { newCode, ulidTime } from "../migrate/codes.mjs";
import { COUNTED } from "./store.mjs";

const HOUR = 3600_000;
const DAY = 24 * HOUR;
// An account older than its code means the email already had a VOF account
// (Stoat then returns that old account).
const CLOCK_SLACK = 10 * 60_000;

/** A refusal the member should see. */
export class Refusal extends Error {
  constructor(reason, message, status = 403, extra = {}) {
    super(message);
    Object.assign(this, { reason, status, extra });
  }
}

const hours = (n) =>
  n % 24 === 0 && n >= 48
    ? `${n / 24} days`
    : n === 1
      ? "1 hour"
      : `${n} hours`;

export class Invites {
  constructor({ settings, store, log = console, now = () => Date.now() }) {
    Object.assign(this, { settings, store, log, now });
    this.queue = Promise.resolve();
  }

  /** New installs start paused until an admin turns invites on. */
  async init() {
    const state = await this.store.getState();
    if (state.paused === undefined) await this.store.setState({ paused: true });
    return this;
  }

  async isOn() {
    return !(await this.store.getState()).paused;
  }

  #serial(fn) {
    const run = this.queue.then(fn);
    this.queue = run.catch(() => {});
    return run;
  }

  /** Why this member can't make a link right now, or null. */
  #refusal(who, { state, member, links }) {
    const S = this.settings;
    const now = this.now();
    if (!who.inServer)
      return new Refusal(
        "not_member",
        "Only members of the MarkZ server can invite friends.",
      );
    if (state.paused)
      return new Refusal(
        "paused",
        "Friend invites are switched off right now. Check back soon.",
      );
    if (member.stopped)
      return new Refusal(
        "stopped",
        "An admin has turned off invites for your account.",
      );
    if (who.timeoutUntil > now)
      return new Refusal(
        "timeout",
        "You can't invite friends while you're in a timeout.",
      );
    if (who.staff) return null; // no wait, no limit
    if (!who.noWait) {
      const opensAt = who.joinedAt + S.waitHours * HOUR;
      if (opensAt > now)
        return new Refusal(
          "wait",
          `New members can invite friends ${hours(S.waitHours)} after joining.`,
          403,
          { opensAt },
        );
    }
    if (links.filter((l) => COUNTED.includes(l.state)).length >= S.perMember)
      return new Refusal("none_left", "You've used all your invites.");
    if (links.filter((l) => l.createdAt > now - DAY).length >= S.maxLinksPerDay)
      return new Refusal(
        "too_many",
        "You've made a lot of links today. Try again tomorrow.",
        429,
      );
    return null;
  }

  async #load(userId) {
    const [state, member, links] = await Promise.all([
      this.store.getState(),
      this.store.getMember(userId),
      this.store.linksBy(userId),
    ]);
    return { state, member, links };
  }

  /** What a member sees about their links. */
  async #view(links, paused) {
    const names = await this.store.names(
      links.filter((l) => l.state === "joined").map((l) => l.friendId),
    );
    return links.map((l) => ({
      code: l._id,
      url: `${this.settings.webUrl}/login/create/${l._id}`,
      state: l.state === "open" && paused ? "on_hold" : l.state,
      createdAt: l.createdAt,
      expiresAt: l.expiresAt,
      ...(l.state === "joined"
        ? {
            joinedAt: l.joinedAt,
            friend: names.get(l.friendId)?.name ?? "Deleted account",
          }
        : {}),
    }));
  }

  /** Everything the "Invite a friend" window shows. */
  async overview(who) {
    const data = await this.#load(who.id);
    const refusal = this.#refusal(who, data);
    const S = this.settings;
    const counted = data.links.filter((l) => COUNTED.includes(l.state));
    return {
      ok: true,
      canInvite: !refusal,
      ...(refusal
        ? {
            reason: refusal.reason,
            message: refusal.message,
            ...refusal.extra,
          }
        : {}),
      unlimited: who.staff,
      limit: S.perMember,
      left: Math.max(0, S.perMember - counted.length),
      linkHours: S.linkHours,
      paused: !!data.state.paused,
      canPause: who.privileged,
      links: await this.#view(counted, data.state.paused),
    };
  }

  create(who) {
    return this.#serial(async () => {
      const refusal = this.#refusal(who, await this.#load(who.id));
      if (refusal) throw refusal;
      const now = this.now();
      const code = newCode();
      // Our record first: if the second step fails there is no working code
      // that nobody knows about.
      await this.store.addLink({
        _id: code,
        by: who.id,
        state: "open",
        createdAt: now,
        expiresAt: now + this.settings.linkHours * HOUR,
      });
      try {
        await this.store.openCode(code);
      } catch (err) {
        await this.store.removeLink(code);
        throw err;
      }
      this.log.info(`Link ${code} made by ${who.id}`);
      return this.overview(who);
    });
  }

  cancel(who, code) {
    return this.#serial(async () => {
      const link = await this.store.getLink(code);
      if (!link || link.by !== who.id)
        throw new Refusal("not_found", "That link isn't yours.", 404);
      if (
        link.state !== "open" ||
        !(await this.#end(link, "cancelled", "self"))
      )
        throw new Refusal(
          "used",
          "That link has already been used or has run out.",
          409,
        );
      return this.overview(who);
    });
  }

  /** Close an unused link. False if someone has just signed up with it. */
  async #end(link, state, why) {
    if ((await this.store.dropUnusedCode(link._id)) === "used") return false;
    await this.store.setLink(link._id, {
      state,
      endedAt: this.now(),
      endReason: why,
    });
    return true;
  }

  // ------------------------------------------------------------ for admins

  #adminOnly(who) {
    if (!who.admin) throw new Refusal("admins", "Only VOF admins can do this.");
  }

  /** Who invited this member, whom they invited, and are they stopped? */
  async inspect(who, userId) {
    this.#adminOnly(who);
    const { state, member, links } = await this.#load(userId);
    const from = await this.store.linkOfFriend(userId);
    const names = await this.store.names(
      [
        userId,
        from?.by,
        member.stoppedBy,
        ...links.map((l) => l.friendId),
      ].filter(Boolean),
    );
    const person = (id) => ({
      id,
      ...(names.get(id) ?? { name: "Unfinished or deleted account" }),
    });
    const used = links.filter((l) => COUNTED.includes(l.state)).length;
    return {
      ok: true,
      user: person(userId),
      invitedBy: from ? { ...person(from.by), at: from.claimedAt } : null,
      stopped: !!member.stopped,
      ...(member.stopped
        ? { stoppedBy: person(member.stoppedBy), stoppedAt: member.stoppedAt }
        : {}),
      paused: !!state.paused,
      limit: this.settings.perMember,
      used,
      open: links.filter((l) => l.state === "open").length,
      invited: links
        .filter((l) => l.friendId && !l.reused)
        .map((l) => ({
          ...person(l.friendId),
          at: l.claimedAt,
          finished: l.state === "joined",
        })),
    };
  }

  /** Stop (or allow again) one member's invites. Stopping kills open links. */
  setStopped(who, userId, stopped) {
    this.#adminOnly(who);
    return this.#serial(async () => {
      await this.store.setMember(userId, {
        stopped,
        stoppedBy: who.id,
        stoppedAt: this.now(),
      });
      if (stopped) {
        for (const l of await this.store.linksBy(userId))
          if (l.state === "open") await this.#end(l, "cancelled", "stopped");
      }
      this.log.info(
        `Invites of ${userId} ${stopped ? "stopped" : "allowed"} by ${who.id}`,
      );
      return this.inspect(who, userId);
    });
  }

  /**
   * The one switch for everybody. While paused nobody can make a link and the
   * links already sent stop working; they work again when it's lifted, if they
   * haven't run out.
   */
  setPaused(who, paused) {
    if (!who.privileged)
      throw new Refusal("admins", "Only platform admins can do this.");
    return this.#serial(async () => {
      await this.store.setState({
        paused,
        pausedBy: who.id,
        pausedAt: this.now(),
      });
      await this.#sync(paused);
      this.log.info(`Invites ${paused ? "paused" : "turned on"} by ${who.id}`);
      return this.overview(who);
    });
  }

  /** Make Stoat's codes match the switch. */
  async #sync(paused) {
    await this.#findClaims();
    const now = this.now();
    for (const l of await this.store.linksInState(["open"])) {
      if (paused) await this.store.dropUnusedCode(l._id);
      else if (l.expiresAt > now) await this.store.restoreCode(l._id);
    }
  }

  // ------------------------------------------------------ the regular check

  /** Runs every CHECK_SECONDS. */
  tick() {
    return this.#serial(async () => {
      await this.#findClaims();
      await this.#finish();
      await this.#expire();
      await this.#dropLeavers();
      // Also catches a switch that was only half done when we were restarted
      await this.#sync(!!(await this.store.getState()).paused);
    });
  }

  /** Notice sign-ups, and remove the code so it can't work twice. */
  async #findClaims() {
    const links = [
      ...(await this.store.linksInState(["open"])),
      // someone may have been mid sign-up when the link ended
      ...(await this.store.endedSince(this.now() - HOUR)),
    ];
    const claims = await this.store.claims(links.map((l) => l._id));
    for (const l of links) {
      const friendId = claims.get(l._id);
      if (!friendId) continue;
      const made = ulidTime(friendId);
      const reused = made !== null && made < l.createdAt - CLOCK_SLACK;
      await this.store.setLink(l._id, {
        state: "claimed",
        friendId,
        claimedAt: this.now(),
        ...(reused ? { reused } : {}),
      });
      await this.store.dropCode(l._id);
      this.log.info(
        `Link ${l._id} of ${l.by} used by ${friendId}${reused ? " (existing account)" : ""}`,
      );
    }
  }

  /** A friend counts as joined once they've confirmed their email and picked a
   *  username. (An email that already had an account never gets there, and
   *  looks the same to the member, so nobody can test who is on VOF.) */
  async #finish() {
    const now = this.now();
    const claimed = [
      ...(await this.store.linksInState(["claimed"])),
      ...(await this.store.unfinishedSince(now - 30 * DAY)),
    ];
    const names = await this.store.names(
      claimed.filter((l) => !l.reused).map((l) => l.friendId),
    );
    for (const l of claimed) {
      if (!l.reused && names.has(l.friendId))
        await this.store.setLink(l._id, { state: "joined", joinedAt: now });
      else if (
        l.state === "claimed" &&
        Math.max(l.expiresAt, l.claimedAt + DAY) <= now
      )
        await this.store.setLink(l._id, {
          state: "expired",
          endedAt: now,
          endReason: "unfinished",
        });
    }
  }

  async #expire() {
    const now = this.now();
    for (const l of await this.store.linksInState(["open"]))
      if (l.expiresAt <= now) await this.#end(l, "expired", "time");
  }

  /** Links of someone who left, was kicked or was banned stop working. */
  async #dropLeavers() {
    const open = await this.store.linksInState(["open"]);
    const here = await this.store.inServer(this.settings.serverId, [
      ...new Set(open.map((l) => l.by)),
    ]);
    for (const l of open)
      if (!here.has(l.by)) await this.#end(l, "cancelled", "left");
  }
}
