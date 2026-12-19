// Remembers which items a bot already posted (article URLs, video ids, email ids),
// so a restart or re-run never posts them twice. One small JSON file per bot.

import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

export class SeenStore {
  /**
   * @param {string} file   e.g. /data/intel-feed.seen.json
   * @param {object} [o]
   * @param {number} [o.maxItems] keep at most this many (oldest dropped first), default 5000
   * @param {number} [o.maxAgeDays] forget items older than this, default 60
   */
  constructor(file, { maxItems = 5000, maxAgeDays = 60, now = () => Date.now() } = {}) {
    this.file = file;
    this.maxItems = maxItems;
    this.maxAgeMs = maxAgeDays * 86_400_000;
    this.now = now;
    this.items = new Map(); // key -> first-seen time (ms)
    try {
      const data = JSON.parse(readFileSync(file, 'utf8'));
      for (const [k, t] of Object.entries(data.items ?? {})) this.items.set(k, Number(t));
    } catch (e) {
      if (e.code !== 'ENOENT') throw new Error(`Can't read ${file}: ${e.message}`);
    }
  }

  has(key) {
    return this.items.has(String(key));
  }

  /** Mark as posted and save right away. */
  add(key) {
    this.items.delete(String(key));
    this.items.set(String(key), this.now());
    this.save();
  }

  /** Items from the list not seen yet, in their original order. */
  filterNew(keys) {
    return keys.filter(k => !this.has(k));
  }

  get size() {
    return this.items.size;
  }

  save() {
    const cutoff = this.now() - this.maxAgeMs;
    for (const [k, t] of this.items) if (t < cutoff) this.items.delete(k);
    while (this.items.size > this.maxItems) this.items.delete(this.items.keys().next().value);
    mkdirSync(dirname(this.file), { recursive: true });
    const tmp = `${this.file}.tmp-${process.pid}`;
    writeFileSync(tmp, JSON.stringify({ items: Object.fromEntries(this.items) }));
    renameSync(tmp, this.file); // atomic: a crash never leaves a half-written file
  }
}
