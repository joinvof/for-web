import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { VofClient, VofError, byteLength } from '../vof.mjs';
import { main } from '../cli.mjs';

const CH = '01MA27RV2EGRNG4N75F9NPT0CH';
const SERVER = '01MA15BH5YSRENYH3VDMBNZ1YG';

/** A fake Stoat API. `script` maps "METHOD path" to a list of responses used in turn. */
function fakeApi(script = {}) {
  const calls = [];
  let n = 0;
  const fetch = async (url, init) => {
    const path = url.replace(/^https:\/\/chat\.joinvof\.com\/(api|autumn)/, '');
    const key = `${init.method} ${path}`;
    calls.push({ url, key, headers: init.headers, body: init.body instanceof FormData ? init.body : init.body && JSON.parse(init.body) });
    const queue = script[key] ?? script[`${init.method} *`];
    let r = Array.isArray(queue) ? (queue.length > 1 ? queue.shift() : queue[0]) : queue;
    if (typeof r === 'function') r = r(calls.at(-1));
    if (!r) r = { status: 200, json: { _id: `MSG${++n}` } };
    if (r.throw) throw new Error(r.throw);
    return {
      ok: r.status >= 200 && r.status < 300,
      status: r.status,
      headers: new Headers(r.headers ?? {}),
      text: async () => (r.json === undefined ? '' : JSON.stringify(r.json)),
    };
  };
  return { fetch, calls };
}

const client = (api, extra = {}) => new VofClient({ token: 'T', fetch: api.fetch, sleep: async () => {}, log: { warn() {}, error() {} }, env: {}, ...extra });

test('sends a message with the bot token and an idempotency key', async () => {
  const api = fakeApi();
  const sent = await client(api).send(CH, 'Hello ’world’');
  assert.equal(sent.length, 1);
  const c = api.calls[0];
  assert.equal(c.key, `POST /channels/${CH}/messages`);
  assert.equal(c.headers['x-bot-token'], 'T');
  assert.ok(c.headers['Idempotency-Key'].length <= 64);
  assert.deepEqual(c.body, { content: 'Hello ’world’' });
});

test('long text becomes several messages, each under the byte cap, in order', async () => {
  const api = fakeApi();
  const text = Array.from({ length: 120 }, (_, i) => `Line ${i} — “quoted” 📈 ${'z'.repeat(20)}`).join('\n');
  const sent = await client(api).send(CH, text);
  assert.ok(sent.length > 1);
  const keys = new Set();
  for (const c of api.calls) {
    assert.ok(byteLength(c.body.content) <= 2000);
    keys.add(c.headers['Idempotency-Key']);
  }
  assert.equal(keys.size, api.calls.length, 'every part has its own key');
  assert.equal(api.calls.map(c => c.body.content).join('\n'), text);
});

test('embed text counts toward the cap; embeds, files and reply go on the first message only', async () => {
  const api = fakeApi({ 'POST /attachments': [{ status: 200, json: { id: 'FILE1' } }] });
  const dir = mkdtempSync(join(tmpdir(), 'vofp-'));
  writeFileSync(join(dir, 'a.png'), Buffer.from([137, 80, 78, 71]));
  await client(api).send(CH, {
    content: 'w '.repeat(1500),
    embeds: [{ title: 'T'.repeat(150), description: 'd'.repeat(500), colour: '#1E3A8A', url: 'https://themarkzshow.com' }],
    files: [join(dir, 'a.png')],
    replyTo: 'MSG0',
    as: { name: 'Intel Feed with a much too long display name', avatar: 'https://x/y.png' },
  });
  const [up, first, second] = api.calls;
  assert.equal(up.url, 'https://chat.joinvof.com/autumn/attachments');
  assert.equal(up.body.get('file').name, 'a.png');
  assert.equal(up.body.get('file').type, 'image/png');
  assert.equal(first.body.embeds[0].title.length, 100);
  assert.deepEqual(first.body.attachments, ['FILE1']);
  assert.equal(first.body.replies[0].id, 'MSG0');
  assert.ok(byteLength(first.body.content) + 500 <= 2000);
  assert.equal(second.body.embeds, undefined);
  assert.equal(second.body.attachments, undefined);
  assert.equal(first.body.masquerade.name.length, 32);
  assert.equal(second.body.masquerade.name, first.body.masquerade.name);
});

test('waits out a 429 and retries with a fresh key', async () => {
  const waits = [];
  const api = fakeApi({ [`POST /channels/${CH}/messages`]: [{ status: 429, json: { retry_after: 3000 } }, { status: 200, json: { _id: 'OK' } }] });
  const sent = await client(api, { sleep: async ms => waits.push(ms) }).send(CH, 'hi');
  assert.equal(sent[0]._id, 'OK');
  assert.ok(waits[0] >= 3000);
  assert.notEqual(api.calls[0].headers['Idempotency-Key'], api.calls[1].headers['Idempotency-Key']);
});

test('retries a 502 with the same key, and a duplicate-key reply counts as posted', async () => {
  const api = fakeApi({ [`POST /channels/${CH}/messages`]: [{ status: 502 }, { status: 409, json: { type: 'DuplicateNonce' } }] });
  const sent = await client(api).send(CH, 'hi');
  assert.equal(sent[0].duplicate, true);
  assert.equal(api.calls[0].headers['Idempotency-Key'], api.calls[1].headers['Idempotency-Key']);
});

test('network errors are retried, then reported', async () => {
  const api = fakeApi({ 'POST *': { throw: 'ECONNRESET' } });
  await assert.rejects(client(api).send(CH, 'hi'), /Can't reach VOF/);
  assert.equal(api.calls.length, 4);
});

test('missing permission explains the Bots role fix', async () => {
  const api = fakeApi({ 'POST *': { status: 403, json: { type: 'MissingPermission', permission: 'SendEmbeds' } } });
  await assert.rejects(client(api).send(CH, 'hi'), e => e instanceof VofError && /Bots" role/.test(e.message) && e.status === 403);
});

test('pauses when the rate-limit bucket is empty', async () => {
  const waits = [];
  const api = fakeApi({ 'POST *': { status: 200, json: { _id: 'X' }, headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset-after': '4000' } } });
  const c = client(api, { sleep: async ms => waits.push(ms) });
  await c.send(CH, 'one');
  await c.send(CH, 'two');
  assert.ok(waits.length === 1 && waits[0] > 3000 && waits[0] <= 4000);
});

test('finds channels by name, ignoring emoji and case, and caches', async () => {
  const api = fakeApi({
    [`GET /servers/${SERVER}`]: { status: 200, json: { channels: ['C1', 'C2', 'C3'] } },
    'GET /channels/C1': { status: 200, json: { name: '📢 Announcements' } },
    'GET /channels/C2': { status: 200, json: { name: '📰 Daily Links' } },
    'GET /channels/C3': { status: 403, json: { type: 'NotFound' } },
  });
  const c = client(api, { serverId: SERVER });
  assert.equal(await c.channelId('daily links'), 'C2');
  assert.equal(await c.channelId('Daily-Links'), 'C2');
  assert.equal(api.calls.filter(x => x.key.startsWith('GET /servers')).length, 1);
  await assert.rejects(c.channelId('Nope'), /Announcements, 📰 Daily Links/);
  assert.equal(await c.channelId(CH), CH);
});

test('silent and everyone flags; everyone only on the first part', async () => {
  const api = fakeApi();
  await client(api).send(CH, { content: 'x '.repeat(1500), mentionEveryone: true });
  assert.equal(api.calls[0].body.flags, 2);
  assert.equal(api.calls[1].body.flags, undefined);
  await assert.rejects(client(api).send(CH, { content: 'x', silent: true, mentionEveryone: true }), /silent/);
});

test('refuses empty posts and missing token', async () => {
  await assert.rejects(client(fakeApi()).send(CH, '  '), /Nothing to post/);
  await assert.rejects(new VofClient({ env: {}, fetch: fakeApi().fetch }).send(CH, 'x'), /VOF_BOT_TOKEN/);
});

test('alert never throws', async () => {
  const api = fakeApi({ 'POST *': { status: 500 } });
  assert.equal(await client(api, { name: 'intel-feed' }).alert(CH, 'Feed down', 'stack ``` here'), false);
  assert.match(api.calls[0].body.content, /intel-feed: Feed down/);
});

test('cli: posts a card from a file, pins it, and dry-run sends nothing', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'vofp-'));
  const f = join(dir, 'post.md');
  writeFileSync(f, '\uFEFFIt’s live — join us!');
  const api = fakeApi();
  const lines = [];
  const out = { log: l => lines.push(l) };
  await main(['-c', CH, '--text-file', f, '--title', 'Coffee with MarkZ is LIVE', '--url', 'https://youtu.be/x', '--colour', '#B91C1C', '--pin'], { client: client(api), out });
  assert.equal(api.calls[0].body.embeds[0].description, 'It’s live — join us!');
  assert.equal(api.calls[1].key, `POST /channels/${CH}/messages/MSG1/pin`);
  assert.match(lines.at(-1), /Posted 1 message/);

  const api2 = fakeApi();
  await main(['-c', 'x', '--dry-run', 'a '.repeat(1500)], { client: client(api2), out });
  assert.equal(api2.calls.length, 0);
  assert.ok(lines.some(l => /2 message\(s\)/.test(l)));
});
