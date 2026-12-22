// Member reports: tells staff when someone uses "Report message" or "Report user".
//
// Stoat only writes a report to its database (safety_reports, with a copy of what
// was reported in safety_snapshots) and tells nobody. This reads new ones every few
// seconds and posts them in the staff channel. It never changes those collections.

import { idTime } from './moderator.mjs';

export const REASONS = {
  Illegal: 'Breaks the law', IllegalGoods: 'Drugs or illegal goods', IllegalExtortion: 'Extortion or blackmail',
  IllegalPornography: 'Revenge or underage pornography', IllegalHacking: 'Illegal hacking', ExtremeViolence: 'Extreme violence',
  PromotesHarm: 'Promotes harm', UnsolicitedSpam: 'Advertising or spam', Raid: 'Raid or spam attack', SpamAbuse: 'Spam',
  ScamsFraud: 'Scam or fraud', Malware: 'Malware or phishing', Harassment: 'Harassment or bullying', NoneSpecified: 'Other',
  InappropriateProfile: 'Inappropriate profile', Impersonation: 'Impersonation', BanEvasion: 'Ban evasion', Underage: 'Under age',
};

const ABC = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
/** The lowest id a report made at this time could have (ids start with the time). */
export function idAt(ms) {
  let id = '';
  for (let i = 0, t = Math.max(0, Math.floor(ms)); i < 10; i++) { id = ABC[t % 32] + id; t = Math.floor(t / 32); }
  return id + '0'.repeat(16);
}

const OVERLAP_MS = 60_000; // look back this far, in case two reports land out of order
// One person can fill the channel by reporting everything, so past this many the
// rest are only saved, and staff are told once.
const PER_PERSON = 10;
const PER_PERSON_MS = 10 * 60_000;

/** Reads the Stoat database. Connects on first use, so the bot runs without it. */
export class ReportSource {
  constructor(url) { this.url = url; }

  async db() {
    if (!this.client) {
      const { MongoClient } = await import('mongodb');
      const client = new MongoClient(this.url, { serverSelectionTimeoutMS: 5000 });
      try { await client.connect(); } catch (e) { await client.close().catch(() => {}); throw e; }
      this.client = client;
    }
    return this.client.db('revolt');
  }

  async since(id, seen = []) {
    return (await this.db()).collection('safety_reports').find({ _id: { $gte: id, $nin: seen } }).sort({ _id: 1 }).limit(200).toArray();
  }

  /** The reported message as it was when it was reported, even if it's deleted now. */
  async message(reportId) {
    const snap = await (await this.db()).collection('safety_snapshots').findOne({ report_id: reportId, 'content._type': 'Message' });
    return snap?.content ?? null;
  }

  async user(id) { return id ? (await this.db()).collection('users').findOne({ _id: id }, { projection: { username: 1, discriminator: 1 } }) : null; }
  async channel(id) { return id ? (await this.db()).collection('channels').findOne({ _id: id }, { projection: { server: 1, channel_type: 1 } }) : null; }
  async close() { await this.client?.close(); }
}

// Quoted text must not tag anyone. Stoat ignores tags inside code blocks today; this
// keeps it so, because it refuses a whole post over an @everyone the bot may not send.
const ZW = '\u200b';
const quote = (s, max) => {
  const t = String(s ?? '').replace(/```/g, "'''").replace(/@(?=everyone|online)/gi, `@${ZW}`).replace(/<(?=[@%#])/g, `<${ZW}`).trim();
  return t ? `\n\`\`\`\n${t.length > max ? t.slice(0, max) + '…' : t}\n\`\`\`` : '';
};

export class Reports {
  constructor({ settings, vof, state, source, log = console, now = () => Date.now() }) {
    Object.assign(this, { settings, vof, state, source, log, now, busy: false, recent: new Map() });
  }

  /** Post every report staff haven't seen. One that can't be posted is tried again next time. */
  async poll() {
    if (this.busy) return;
    this.busy = true;
    try {
      const saved = this.state.data.reports ??= { from: this.now() - this.settings.reportsFirstDays * 86400_000, seen: [] };
      let stuck = Infinity;
      let newest = saved.from;
      for (const r of await this.source.since(idAt(saved.from - OVERLAP_MS), saved.seen)) {
        const time = idTime(r._id);
        const recent = (this.recent.get(r.author_id) ?? []).filter(t => time - t < PER_PERSON_MS);
        try {
          if (recent.length < PER_PERSON) await this.post(await this.text(r));
          else if (recent.length === PER_PERSON) {
            await this.post(`🚩 **${await this.name(r.author_id)} has sent more than ${PER_PERSON} reports in 10 minutes.** Their next ones are saved, but won't show here until they slow down.`);
          }
        } catch (e) {
          this.log.warn(`Could not post report ${r._id}, will try again: ${e.message}`);
          stuck = Math.min(stuck, time);
          continue;
        }
        this.recent.set(r.author_id, [...recent, time]);
        newest = Math.max(newest, time);
        // Saved after each one, so a restart doesn't post it twice.
        saved.from = Math.min(newest, stuck);
        const oldest = idAt(saved.from - OVERLAP_MS);
        saved.seen = [...saved.seen, r._id].filter(id => id >= oldest);
        this.state.save();
      }
    } finally { this.busy = false; }
  }

  post(content) { return this.vof.send(this.settings.alertChannel, { content }); }

  async name(id) {
    const u = await this.source.user(id);
    return u ? `${u.username}#${u.discriminator}` : 'a deleted account';
  }

  async text(r) {
    const c = r.content ?? {};
    const by = await this.name(r.author_id);
    const note = quote(r.additional_context, 300);
    const why = `**Reason:** ${REASONS[c.report_reason] ?? c.report_reason ?? 'Not given'}${note && `\n**Their note:**${note}`}`;
    const m = c.type === 'Message' || c.message_id ? await this.source.message(r._id) : null;
    const ch = m ? await this.source.channel(m.channel) : null;
    const elsewhere = ch?.server && ch.server !== this.settings.serverId;

    // Staff here don't moderate other communities, so they don't get to read them.
    if (c.type === 'Server' || (c.type === 'Message' && elsewhere)) {
      return `🚩 **${by} reported something in another community**\n${why}\nThis one is for a VOF platform admin. Report id: \`${r._id}\``;
    }

    const who = await this.name(c.type === 'User' ? c.id : m?.author);
    const lines = [`🚩 **${by} reported ${c.type === 'User' ? who : `a message from ${who}`}**`, why];
    if (m && !elsewhere) {
      const where = ch?.server
        ? `<#${m.channel}> · [Open it](${this.settings.webUrl}/server/${ch.server}/channel/${m.channel}/${m._id})`
        : 'a private chat';
      const files = m.attachments?.length ? `\n(${m.attachments.length} file${m.attachments.length === 1 ? '' : 's'} attached)` : '';
      lines.push(`**Message** in ${where}${quote(m.content, 400)}${files}`);
    }
    return lines.join('\n');
  }
}
