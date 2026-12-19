// Fakes shared by the tests: a scripted web, a fake VOF, a fixed clock.
export const RSS = (items) => `<?xml version="1.0"?><rss version="2.0"><channel><title>Feed</title>${items.map(i => `
  <item><title><![CDATA[${i.title}]]></title><link>${i.url}</link><description>${i.desc ?? ''}</description>
  <pubDate>${new Date(i.at ?? Date.UTC(2026, 11, 19, 12)).toUTCString()}</pubDate></item>`).join('')}</channel></rss>`;

export function fakeWeb(pages) {
  const calls = [];
  const fetch = async (url) => {
    calls.push(url);
    const key = Object.keys(pages).find(k => url.startsWith(k));
    const body = key === undefined ? undefined : pages[key];
    if (body === undefined) return { ok: false, status: 404, text: async () => '' };
    const b = typeof body === 'function' ? body(url) : body;
    return { ok: true, status: 200, text: async () => (typeof b === 'string' ? b : JSON.stringify(b)) };
  };
  return { fetch, calls };
}

export function fakeVof() {
  const sent = [], edits = [];
  let n = 0;
  return {
    sent, edits, token: 'T',
    async send(channel, msg) { const id = `M${++n}`; sent.push({ channel, ...msg, id }); return [{ _id: id }]; },
    async edit(channel, id, { content }) { edits.push({ channel, id, content }); },
    async alert(channel, title, details) { sent.push({ channel, content: `ALERT ${title} ${details}` }); return true; },
    async me() { return { _id: 'BOT' }; },
  };
}

export const quietLog = { info() {}, warn() {}, error() {} };

/** A clock set to an Eastern time, e.g. at('2026-12-16T09:30') (a Wednesday). */
export function at(easternIso) {
  // December: Eastern = UTC-5
  return Date.parse(`${easternIso}:00-05:00`);
}
