import assert from "node:assert/strict";
import { once } from "node:events";
import { after, before, beforeEach, test } from "node:test";

import { simpleParser } from "mailparser";
import nodemailer from "nodemailer";
import { SMTPServer } from "smtp-server";

import { rebrand } from "../rebrand.mjs";
import { createMailer, settings } from "../server.mjs";

const APP = "https://chat.joinvof.com";
const FOOTER = `This email is intended for a@example.com

This email has no association with Stoat or Revolt Platforms Ltd.
Learn more about third party instances here:
https://developers.stoat.chat/faq/`;
const mail = (subject, body) => ({ subject, text: `${body}\n\n${FOOTER}\n` });
const verify = mail(
  "Verify your account.",
  `Almost there!\nTo complete your sign up, we just need to verify your email.\n\nPlease navigate to: ${APP}/login/verify/abc_-123`,
);

const unbranded = ({ subject, text, html }) =>
  assert.doesNotMatch(subject + text + html, /stoat|revolt/i);

test("each email keeps its link and loses the upstream brand", () => {
  for (const [path, kind] of [
    ["/login/verify/", "verify"],
    ["/login/reset/", "reset"],
    ["/delete/", "deletion"],
  ]) {
    const url = `${APP}${path}abc_-123`;
    const out = rebrand(mail("x", `Please navigate to: ${url}`), "a@b.c", APP);
    assert.equal(out.kind, kind);
    assert.ok(out.text.includes(url));
    assert.ok(out.html.includes(`href="${url}"`));
    unbranded(out);
  }
});

test("suspension keeps the reason, decoded once and escaped in HTML", () => {
  const out = rebrand(
    mail(
      "Account Suspension",
      "Your account has been suspended, for one or more reasons:\nSpam &amp; &lt;b&gt;scams&lt;/b&gt;",
    ),
    "a@b.c",
    APP,
  );
  assert.equal(out.kind, "suspension");
  assert.ok(out.text.includes("Reason: Spam & <b>scams</b>"));
  assert.ok(out.html.includes("Spam &amp; &lt;b&gt;scams&lt;/b&gt;"));
  unbranded(out);
});

test("an unknown email still goes out, without the upstream brand", () => {
  const out = rebrand(
    mail("News from Stoat", "Something new happened."),
    "a@b.c",
    APP,
  );
  assert.equal(out.kind, "other");
  assert.equal(out.subject, "News from VOF");
  assert.ok(out.text.includes("Something new happened."));
  unbranded(out);
});

test("settings are checked", () => {
  assert.throws(() => settings({}), /UPSTREAM_HOST/);
  const { upstream } = settings({ UPSTREAM_HOST: "h", UPSTREAM_PORT: "2525" });
  assert.equal(upstream.requireTLS, true);
});

// The whole path, with a stand-in for Postmark
let received, provider, mailer, client;
const listen = async (server) => {
  server.listen(0, "127.0.0.1");
  await once(server.server, "listening");
  return server.server.address().port;
};

before(async () => {
  provider = new SMTPServer({
    disabledCommands: ["STARTTLS"],
    allowInsecureAuth: true,
    onAuth: ({ username, password }, _s, done) =>
      username === "key" && password === "secret"
        ? done(null, { user: 1 })
        : done(new Error("Invalid login")),
    async onData(stream, session, done) {
      const to = session.envelope.rcptTo[0].address;
      received.push({ mail: await simpleParser(stream), to });
      done();
    },
  });
  const port = await listen(provider);
  mailer = createMailer({
    appUrl: APP,
    fromName: "VOF",
    upstream: { host: "127.0.0.1", port, ignoreTLS: true },
    log: () => {},
  });
  const mailerPort = await listen(mailer);
  client = (pass) =>
    nodemailer.createTransport({
      host: "127.0.0.1",
      port: mailerPort,
      ignoreTLS: true,
      auth: pass && { user: "key", pass },
    });
});
beforeEach(() => (received = []));
after(() => {
  mailer.close();
  provider.close();
});

const envelope = { from: "noreply@joinvof.com", to: "a+b@example.com" };

test("an email is passed on with the chat server's own login", async () => {
  await client("secret").sendMail({ ...envelope, ...verify });
  const [{ mail: out, to }] = received;
  assert.equal(out.from.text, '"VOF" <noreply@joinvof.com>');
  assert.equal(to, "a+b@example.com");
  assert.equal(out.subject, "Confirm your email for VOF");
  assert.ok(out.text.includes(`${APP}/login/verify/abc_-123`));
  unbranded(out);
});

test("the chat server hears about it when the provider refuses", async () => {
  await assert.rejects(
    client("wrong").sendMail({ ...envelope, ...verify }),
    /451/,
  );
  assert.equal(received.length, 0);
});

test("nothing is sent without a login", async () => {
  await assert.rejects(client().sendMail({ ...envelope, ...verify }));
  assert.equal(received.length, 0);
});
