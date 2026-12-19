// One-use invite codes.
//
// Stoat v0.16.5 marks an invite as used when someone signs up with it, but it
// never checks that mark: a used code keeps working for more sign-ups. VOF hands
// out one code per Telegram member, so the guard refuses a code that has
// already made an account.
//
// The guard keeps its own list of used codes in /data/used-invites.txt (one per
// line) and, on start, also reads past successful sign-ups from its records.

import { createReadStream } from "node:fs";
import { appendFile, mkdir, readFile, readdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline";

export class InviteLedger {
  /**
   * @param {object} o
   * @param {string} o.file     where used codes are kept
   * @param {string} [o.logDir] guard records to read past sign-ups from
   * @param {number} [o.holdMs] how long a sign-up in progress holds its code
   */
  constructor({ file, logDir, holdMs = 120_000, now = () => Date.now() }) {
    Object.assign(this, { file, logDir, holdMs, now });
    this.used = new Set();
    this.held = new Map(); // code -> time the hold ends
  }

  async load() {
    try {
      for (const line of (await readFile(this.file, "utf8")).split("\n")) {
        if (line.trim()) this.used.add(line.trim());
      }
    } catch {
      /* first run */
    }
    if (!this.logDir) return this;
    let files = [];
    try {
      files = (await readdir(this.logDir)).filter((f) => f.endsWith(".jsonl"));
    } catch {
      return this;
    }
    for (const f of files) {
      const rl = createInterface({
        input: createReadStream(join(this.logDir, f)),
      });
      for await (const line of rl) {
        if (!line.includes('"account_create"')) continue;
        try {
          const e = JSON.parse(line);
          if (e.event === "account_create" && e.invite)
            this.used.add(String(e.invite));
        } catch {
          /* skip a bad line */
        }
      }
    }
    return this;
  }

  /** True if the code already made an account (or one is being made with it). */
  taken(code) {
    if (this.used.has(code)) return true;
    const until = this.held.get(code);
    return until !== undefined && until > this.now();
  }

  /** Reserve a code while its sign-up runs. False if someone else has it. */
  hold(code) {
    if (this.taken(code)) return false;
    this.held.set(code, this.now() + this.holdMs);
    if (this.held.size > 5000) {
      const t = this.now();
      for (const [c, until] of this.held) if (until <= t) this.held.delete(c);
    }
    return true;
  }

  release(code) {
    this.held.delete(code);
  }

  async markUsed(code) {
    this.held.delete(code);
    if (this.used.has(code)) return;
    this.used.add(code);
    try {
      await mkdir(dirname(this.file), { recursive: true });
      await appendFile(this.file, code + "\n");
    } catch (err) {
      console.error("[guard] could not save used invite", err);
    }
  }
}
