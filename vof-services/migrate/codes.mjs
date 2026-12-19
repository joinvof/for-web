import { randomInt } from 'node:crypto';

// No 0/O, 1/I/L: easy to read out and type on a phone.
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

/** A new invite code like VOF-7KQ2-M9XD (about 40 bits of randomness). */
export function newCode() {
  const pick = n => Array.from({ length: n }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');
  return `VOF-${pick(4)}-${pick(4)}`;
}

const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

/** The time (ms) a Stoat id (a ULID) was made, or null. */
export function ulidTime(id) {
  if (typeof id !== 'string' || id.length !== 26) return null;
  let t = 0;
  for (const ch of id.slice(0, 10).toUpperCase()) {
    const v = CROCKFORD.indexOf(ch);
    if (v < 0) return null;
    t = t * 32 + v;
  }
  return t;
}

export const ULID_RE = /^[0-9A-HJKMNP-TV-Z]{26}$/;
