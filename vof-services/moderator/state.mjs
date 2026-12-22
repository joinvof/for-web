// What the bot has to remember across restarts: saved notes, the welcome
// message, and recent strikes. One small JSON file.

import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

export class ModState {
  /** @param {string|null} file  null keeps everything in memory */
  constructor(file) {
    this.file = file;
    this.data = { notes: {}, welcome: { on: true, text: null, lastId: null }, badWords: { on: true, added: [], off: [] }, strikes: {} };
    if (!file) return;
    try {
      const saved = JSON.parse(readFileSync(file, 'utf8'));
      this.data = { ...this.data, ...saved, welcome: { ...this.data.welcome, ...saved.welcome }, badWords: { ...this.data.badWords, ...saved.badWords } };
    } catch (e) {
      // Refuse to start on a damaged file: starting empty would overwrite the notes.
      if (e.code !== 'ENOENT') throw new Error(`Can't read ${file}: ${e.message}`);
    }
  }

  save() {
    if (!this.file) return;
    mkdirSync(dirname(this.file), { recursive: true });
    const tmp = `${this.file}.tmp-${process.pid}`;
    writeFileSync(tmp, JSON.stringify(this.data, null, 1));
    renameSync(tmp, this.file);
  }

  /** Record a strike and return how many this member has within the window. */
  strike(userId, now, windowMs) {
    for (const [id, times] of Object.entries(this.data.strikes)) {
      const kept = times.filter(t => now - t < windowMs);
      if (kept.length) this.data.strikes[id] = kept;
      else delete this.data.strikes[id];
    }
    const mine = [...(this.data.strikes[userId] ?? []), now];
    this.data.strikes[userId] = mine;
    this.save();
    return mine.length;
  }

  clearStrikes(userId) {
    delete this.data.strikes[userId];
    this.save();
  }
}
