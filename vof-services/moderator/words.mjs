// The bad-word filter. An entry is a word; a * at either end also catches
// longer words ("bitch*" catches "bitches").
//
// Whole words are compared, never bits of words, so Scunthorpe, assassin and
// shiitake are fine. Mild words (damn, hell, crap) and words with an everyday
// meaning or that are people's names (Dick, cock, coon) are left out on
// purpose; staff can add them with /badwords add.

const STANDARD = `
*fuck* fuk fuking fukin fck fcking fcker fcked fvck* phuck*
shit shits shitty shittier shittiest shitter shitting shitted shithead* shithole* shitshow shitface* shitstorm
bullshit* horseshit dipshit* apeshit batshit chickenshit
bitch* sonofabitch asshole* arsehole* dumbass* jackass* asshat* dickhead*
cunt* twat twats pussy pussies cocksuck* whore* slut sluts slutty bastard* wank wanker*
tits titties jizz blowjob* handjob* dildo*
nigger* nigga niggas niggaz faggot* fag fags kike kikes gook gooks chinks spics wetback*
raghead* towelhead* beaner beaners tranny trannies retard retards retarded
`.trim().split(/\s+/);

// Letters and digits used to disguise a word. "1" can be an i or an l, see readings().
const FOLD = {
  0: 'o', 3: 'e', 4: 'a', 5: 's', 7: 't', 8: 'b', '@': 'a', $: 's', '!': 'i', '|': 'i',
  а: 'a', в: 'b', с: 'c', е: 'e', ё: 'e', н: 'h', і: 'i', к: 'k', м: 'm', о: 'o', р: 'p', т: 't', и: 'u', у: 'y', х: 'x', ѕ: 's',
  α: 'a', β: 'b', ε: 'e', ι: 'i', κ: 'k', ν: 'v', ο: 'o', ρ: 'p', τ: 't', υ: 'u', ı: 'i',
};
const fold = s => s.replace(/[^a-z]/gu, c => FOLD[c] ?? c);
const plain = s => s.normalize('NFKD').replace(/[\p{M}\u200b-\u200f\u2060\ufeff\u00ad]/gu, '').toLowerCase();

/** A word typed by staff as a list entry, or null if it can't be one. */
export function cleanEntry(text) {
  const entry = plain(String(text));
  return /^\*?[a-z]{3,40}\*?$/.test(entry) ? entry : null;
}

function compile(entry) {
  const word = entry.replaceAll('*', '');
  const before = entry.startsWith('*'), after = entry.endsWith('*');
  // Any letter may be stretched ("shiiit"), but a double letter must stay double.
  const letters = word.replace(/(.)\1*/g, run => (run.length > 1 ? `${run[0]}{${run.length},}` : `${run}+`));
  return { entry, word, before, after, regex: new RegExp(`${before ? '' : '^'}${letters}${after ? '' : '$'}`) };
}

/** "f*ck": hidden letters match anything, if the first letter and half of the word can be seen. */
function matchesMasked(token, { word, before, after }) {
  for (let start = 0; start + word.length <= token.length; start++) {
    const part = token.slice(start, start + word.length);
    const fits = (before || start === 0) && (after || start + word.length === token.length);
    if (fits && part[0] === word[0] && part.replace(/[*#]/g, '').length * 2 >= word.length
      && [...part].every((c, i) => c === word[i] || c === '*' || c === '#')) return true;
  }
  return false;
}

/** The ways a piece of text without spaces can be read as words. */
function readings(raw) {
  // Keep $ and @ where they stand for a letter ("$hit", "bitche$"); drop other punctuation around it.
  const token = raw.replace(/^[^\p{L}\p{N}$@]+|[^\p{L}\p{N}$]+$/gu, '');
  if (!/\p{L}/u.test(token)) return [];
  const out = new Set(token.split(/[^\p{L}]+/u));
  for (const one of token.includes('1') ? ['i', 'l'] : ['']) {
    const folded = fold(token.replaceAll('1', one));
    for (const part of folded.split(/[^a-z]+/)) out.add(part);
    // "f.u.c.k" and "sh-it", but not "who're"
    for (const part of folded.split(/['’‘`]/)) out.add(part.replace(/[^a-z]/g, ''));
  }
  out.delete('');
  return [...out];
}

export class BadWords {
  /** @param {{added: string[], off: string[]}} data  what staff changed; kept in ModState */
  constructor(data) {
    this.data = data;
    this.#compile();
  }

  #compile() {
    const off = new Set(this.data.off);
    this.entries = [...new Set([...STANDARD.filter(x => !off.has(x)), ...this.data.added])].map(compile);
  }

  /** The list entry that the text breaks, or null. */
  find(content) {
    const text = plain(String(content ?? ''))
      .replace(/<[@#%][^>\s]*>|:[0-9a-z]{26}:|\bhttps?:\/\/\S+/g, ' '); // tags, emoji and links
    const match = test => this.entries.find(test)?.entry ?? null;
    let spelled = '';
    for (const raw of [...text.split(/\s+/), '']) {
      const words = readings(raw);
      const found = words.length && match(e => words.some(w => e.regex.test(w)));
      if (found) return found;
      if (/\p{L}[*#]+\p{L}/u.test(raw)) {
        const token = fold(raw.replace(/^[^\p{L}\p{N}$@]+|[^\p{L}\p{N}$]+$/gu, ''));
        const masked = match(e => matchesMasked(token, e));
        if (masked) return masked;
      }
      // "s h i t": single letters in a row
      if (/^[\p{L}\p{N}$@!]$/u.test(raw)) { spelled += fold(raw.replace('1', 'i')); continue; }
      const letters = spelled;
      spelled = '';
      const spaced = letters.length > 2 && match(e => e.regex.test(letters) || (e.word.length > 3 && letters.includes(e.word)));
      if (spaced) return spaced;
    }
    return null;
  }

  /** @returns {string[]} the entries that changed */
  add(entry) {
    if (this.data.off.includes(entry)) this.data.off = this.data.off.filter(x => x !== entry);
    else if (this.entries.some(e => e.entry === entry)) return [];
    else this.data.added.push(entry);
    this.#compile();
    return [entry];
  }

  /** Takes off every entry that would still catch the word. */
  remove(entry) {
    const word = entry.replaceAll('*', '');
    const gone = this.entries.filter(e => e.entry === entry || e.regex.test(word)).map(e => e.entry);
    this.data.added = this.data.added.filter(x => !gone.includes(x));
    this.data.off.push(...gone.filter(x => STANDARD.includes(x)));
    this.#compile();
    return gone;
  }
}
