import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadSettings } from '../config.mjs';
import { idTime } from '../moderator.mjs';
import { idAt, Reports } from '../reports.mjs';
import { ModState } from '../state.mjs';

const T0 = Date.UTC(2026, 11, 22);
const at = (ms, tail) => idAt(ms).slice(0, 10) + tail.padStart(16, '0');

function setup({ reports = [], messages = {}, channels = {}, env = {} } = {}) {
  const sent = [];
  const x = { sent, reports, fail: null, clock: T0, saves: 0 };
  const source = {
    async since(id, seen) { return x.reports.filter(r => r._id >= id && !seen.includes(r._id)).sort((a, b) => (a._id < b._id ? -1 : 1)); },
    async message(id) { return messages[id] ?? null; },
    async user(id) { return id === 'gone' ? null : { username: id, discriminator: '1234' }; },
    async channel(id) { return channels[id] ?? { server: 'S' }; },
  };
  const vof = { async send(channel, m) { if (x.fail?.(m)) throw new Error('nope'); sent.push(m.content); return [{}]; } };
  x.state = new ModState(null);
  x.bot = new Reports({ settings: loadSettings({ VOF_SERVER_ID: 'S', ...env }), vof, source, state: x.state, now: () => x.clock, log: { warn() {} } });
  return x;
}
const report = (id, content, o = {}) => ({ _id: id, author_id: 'joan', content, additional_context: '', ...o });

test('idAt and idTime agree', () => assert.equal(idTime(idAt(T0)), T0));

test('a reported message is posted once, with reason, text and link', async () => {
  const id = at(T0, '1');
  const x = setup({
    reports: [report(id, { type: 'Message', id: 'm1', report_reason: 'ScamsFraud' }, { additional_context: 'asked me for ```money' })],
    messages: { [id]: { _id: 'm1', channel: 'c1', author: 'crook', content: 'Send me crypto' } },
  });
  await x.bot.poll(); await x.bot.poll();
  assert.equal(x.sent.length, 1);
  assert.match(x.sent[0], /joan#1234 reported a message from crook#1234/);
  assert.match(x.sent[0], /Scam or fraud/);
  assert.match(x.sent[0], /asked me for '''money/);
  assert.match(x.sent[0], /Send me crypto/);
  assert.match(x.sent[0], /https:\/\/chat\.joinvof\.com\/server\/S\/channel\/c1\/m1/);
});

test('a reported member, with and without the message it came from', async () => {
  const [a, b] = [at(T0, '1'), at(T0, '2')];
  const x = setup({
    reports: [report(a, { type: 'User', id: 'crook', report_reason: 'Impersonation' }), report(b, { type: 'User', id: 'gone', report_reason: 'Raid', message_id: 'm' })],
    messages: { [b]: { _id: 'm', channel: 'c', author: 'gone', content: 'hello', attachments: [{}] } },
  });
  await x.bot.poll();
  assert.match(x.sent[0], /reported crook#1234\*\*/);
  assert.doesNotMatch(x.sent[0], /Message/);
  assert.match(x.sent[1], /a deleted account/);
  assert.match(x.sent[1], /hello[^]*1 file attached/);
});

test('private messages have no link; other communities stay private', async () => {
  const ids = ['1', '2', '3'].map(n => at(T0, n));
  const x = setup({
    reports: [
      report(ids[0], { type: 'Message', id: 'm', report_reason: 'Harassment' }),
      report(ids[1], { type: 'Message', id: 'm', report_reason: 'Harassment' }),
      report(ids[2], { type: 'User', id: 'crook', report_reason: 'Raid', message_id: 'm' }),
    ],
    messages: {
      [ids[0]]: { _id: 'm', channel: 'dm', author: 'crook', content: 'dm text' },
      [ids[1]]: { _id: 'm', channel: 'other', author: 'crook', content: 'SECRET' },
      [ids[2]]: { _id: 'm', channel: 'other', author: 'crook', content: 'SECRET' },
    },
    channels: { dm: { channel_type: 'DirectMessage' }, other: { server: 'PARFAITLY' } },
  });
  await x.bot.poll();
  assert.match(x.sent[0], /in a private chat[^]*dm text/);
  assert.doesNotMatch(x.sent[0], /https/);
  assert.match(x.sent[1], /another community/);
  assert.doesNotMatch(x.sent.join(), /SECRET/);
});

test('one that fails is retried without blocking or repeating the others', async () => {
  const mk = (ms, n, who) => report(at(ms, n), { type: 'User', id: who, report_reason: 'Raid' });
  const x = setup({ reports: [mk(T0, '1', 'one'), mk(T0 + 1000, '2', 'two'), mk(T0 + 600_000, '3', 'three')] });
  x.fail = m => m.content.includes('reported one');
  await x.bot.poll();
  assert.equal(x.sent.length, 2);
  x.fail = null;
  await x.bot.poll(); await x.bot.poll();
  assert.equal(x.sent.length, 3);
  assert.match(x.sent[2], /reported one/);
});

test('a late arrival is still found; the first run looks back 7 days only', async () => {
  const mk = (ms, n) => report(at(ms, n), { type: 'User', id: `u${n}`, report_reason: 'Raid' });
  const x = setup({ reports: [mk(T0 - 9 * 86400_000, '1'), mk(T0 - 2 * 86400_000, '2'), mk(T0, '3')] });
  await x.bot.poll();
  assert.equal(x.sent.length, 2);
  x.reports.push(mk(T0 - 5000, '4'));
  await x.bot.poll();
  assert.match(x.sent[2], /u4#/);
});

test('someone reporting everything is cut off with one notice; others still get through', async () => {
  const x = setup({ reports: Array.from({ length: 30 }, (_, i) => report(at(T0 + i, 'A' + (i + 10)), { type: 'User', id: 'crook', report_reason: 'Raid' })) });
  x.reports.push(report(at(T0 + 50, 'Z'), { type: 'User', id: 'crook', report_reason: 'Raid' }, { author_id: 'pat' }));
  await x.bot.poll(); await x.bot.poll();
  assert.equal(x.sent.length, 12);
  assert.match(x.sent[10], /joan#1234 has sent more than 10 reports/);
  assert.match(x.sent[11], /pat#1234 reported/);
});

test('quoted text cannot tag anyone', async () => {
  const x = setup({ reports: [report(at(T0, '1'), { type: 'User', id: 'crook', report_reason: 'Raid' }, { additional_context: '@everyone <@01ABC> <%ROLE>' })] });
  await x.bot.poll();
  assert.doesNotMatch(x.sent[0], /@everyone|<@|<%/);
});
