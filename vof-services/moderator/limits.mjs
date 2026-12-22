// Spots floods, repeated text and copy-paste raids. Pure bookkeeping: it looks
// at messages and says what it sees; moderator.mjs decides what to do about it.

/** Text reduced to its letters and digits, so spacing, case and emoji don't hide a repeat. */
export function textKey(content) {
  return String(content ?? '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
}

export class Limits {
  constructor(settings) {
    this.s = settings;
    this.byUser = new Map(); // user id -> [{id, channel, at, key}]
    this.copies = new Map(); // text -> [{id, channel, at, user}], new members only
    this.keepMs = Math.max(settings.repeatMinutes * 60_000, settings.floodSeconds * 1000, settings.floodCleanSeconds * 1000, settings.newFloodSeconds * 1000);
    this.lastSweep = 0;
  }

  /**
   * @param {{id, channel, user, content, mentions: number, isNew: boolean, at: number}} m
   * @returns {null | {kind: 'flood'|'mentions'|'copies'|'repeat', messages: {id, channel}[], count: number, users?: string[]}}
   */
  check(m) {
    const { s } = this;
    this.#sweep(m.at);
    const key = textKey(m.content);
    const mine = (this.byUser.get(m.user) ?? []).filter(x => m.at - x.at < this.keepMs);
    mine.push({ id: m.id, channel: m.channel, at: m.at, key });
    this.byUser.set(m.user, mine);

    const count = m.isNew ? s.newFloodCount : s.floodCount;
    const windowMs = (m.isNew ? s.newFloodSeconds : s.floodSeconds) * 1000;
    const burst = mine.filter(x => m.at - x.at < windowMs);
    if (count > 0 && burst.length >= count) {
      // Clean up from the start of the spree, not only the messages that tripped the limit
      const messages = mine.filter(x => burst.includes(x) || m.at - x.at < s.floodCleanSeconds * 1000);
      return { kind: 'flood', messages, count: burst.length };
    }

    if (m.isNew && s.newMaxMentions > 0 && m.mentions > s.newMaxMentions) {
      return { kind: 'mentions', messages: [{ id: m.id, channel: m.channel }], count: m.mentions };
    }

    if (m.isNew && s.copyAccounts > 1 && key.length >= s.copyMinLetters) {
      const all = (this.copies.get(key) ?? []).filter(x => m.at - x.at < this.keepMs);
      all.push({ id: m.id, channel: m.channel, at: m.at, user: m.user });
      this.copies.set(key, all);
      const users = [...new Set(all.map(x => x.user))];
      if (users.length >= s.copyAccounts) {
        this.copies.set(key, all.map(x => ({ ...x, done: true })));
        return { kind: 'copies', messages: all.filter(x => !x.done), count: all.length, users };
      }
    }

    if (s.repeatCount > 1 && key.length >= s.repeatMinLetters) {
      const same = mine.filter(x => x.key === key && m.at - x.at < s.repeatMinutes * 60_000);
      if (same.length >= s.repeatCount) return { kind: 'repeat', messages: same, count: same.length };
    }
    return null;
  }

  /** Start fresh for a member (after a mute, or when staff unmute them). */
  forget(user) {
    this.byUser.delete(user);
  }

  #sweep(now) {
    if (now - this.lastSweep < 60_000) return;
    this.lastSweep = now;
    for (const map of [this.byUser, this.copies]) {
      for (const [k, items] of map) if (!items.some(x => now - x.at < this.keepMs)) map.delete(k);
    }
  }
}
