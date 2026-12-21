// VOF Mailer: the chat server sends its account emails here over SMTP. Each one
// is rewritten with VOF branding and passed on to the real mail provider, using
// the same login the chat server gave, so no password is kept here.
import { pathToFileURL } from "node:url";

import { simpleParser } from "mailparser";
import nodemailer from "nodemailer";
import { SMTPServer } from "smtp-server";

import { rebrand } from "./rebrand.mjs";

const MAX_BYTES = 1024 * 1024;

export function createMailer({
  appUrl,
  fromName,
  upstream,
  log = console.log,
}) {
  return new SMTPServer({
    name: "vof-mailer",
    // Only reachable on the private Docker network, so no TLS on this hop
    disabledCommands: ["STARTTLS"],
    allowInsecureAuth: true,
    authMethods: ["PLAIN", "LOGIN"],
    disableReverseLookup: true,
    size: MAX_BYTES,
    logger: false,

    // The provider checks the login when the email is handed over
    onAuth(auth, _session, done) {
      done(null, { user: { user: auth.username, pass: auth.password } });
    },

    async onData(stream, session, done) {
      try {
        const mail = await simpleParser(stream);
        if (stream.sizeExceeded) throw new Error("Message too large");

        const { mailFrom, rcptTo } = session.envelope;
        const to = rcptTo.map((r) => r.address);
        const { kind, subject, text, html } = rebrand(
          mail,
          to.join(", "),
          appUrl,
        );

        const transport = nodemailer.createTransport({
          ...upstream,
          auth: session.user,
          connectionTimeout: 15_000,
          greetingTimeout: 15_000,
          socketTimeout: 30_000,
        });
        try {
          await transport.sendMail({
            from: { name: fromName, address: mailFrom.address },
            to,
            replyTo: mail.replyTo?.value?.[0],
            subject,
            text,
            html,
          });
        } finally {
          transport.close();
        }
        // No addresses or links in the log: the links sign people in
        log(`sent ${kind}`);
        done();
      } catch (error) {
        log(`failed: ${error.message}`);
        // The chat server then tells the member that the email didn't go out
        done(Object.assign(new Error("Could not send"), { responseCode: 451 }));
      }
    },
  });
}

/** Read settings from the environment */
export function settings(env = process.env) {
  const port = Number(env.UPSTREAM_PORT || 587);
  const mode = env.UPSTREAM_SECURITY || "starttls";
  if (!env.UPSTREAM_HOST) throw new Error("UPSTREAM_HOST is not set");
  if (!["starttls", "tls", "none"].includes(mode))
    throw new Error("UPSTREAM_SECURITY must be starttls, tls or none");
  return {
    appUrl: (env.APP_URL || "https://chat.joinvof.com").replace(/\/+$/, ""),
    fromName: env.FROM_NAME || "VOF",
    upstream: {
      host: env.UPSTREAM_HOST,
      port,
      secure: mode === "tls",
      requireTLS: mode === "starttls",
      ignoreTLS: mode === "none",
    },
  };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const server = createMailer(settings());
  server.on("error", (error) => console.error(`smtp: ${error.message}`));
  server.listen(2525, "0.0.0.0", () => console.log("VOF Mailer on port 2525"));
  for (const signal of ["SIGINT", "SIGTERM"])
    process.on(signal, () => server.close(() => process.exit(0)));
}
