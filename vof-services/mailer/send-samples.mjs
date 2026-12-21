// Sends one sample of each account email through the running mailer.
// The mail login is read from stdin as JSON so it never shows up in a process
// list: {"username": "...", "password": "...", "from": "...", "to": "..."}
import { text } from "node:stream/consumers";

import nodemailer from "nodemailer";

import { settings } from "./server.mjs";

const { username, password, from, to } = JSON.parse(await text(process.stdin));
const { appUrl } = settings();
const footer = `This email is intended for ${to}\n\nThis email has no association with Stoat or Revolt Platforms Ltd.`;
const samples = {
  "Verify your account.": `Almost there!\n\nPlease navigate to: ${appUrl}/login/verify/SAMPLE\n\n${footer}`,
  "Reset your password.": `You requested a password reset.\n\nPlease navigate to: ${appUrl}/login/reset/SAMPLE\n\n${footer}`,
  "Confirm account deletion.": `You requested to have your account deleted.\n\nPlease navigate to: ${appUrl}/delete/SAMPLE\n\n${footer}`,
  "Account Suspension": `Your account has been suspended, for one or more reasons:\nThis is only a sample\n\n${footer}`,
};

const transport = nodemailer.createTransport({
  host: "127.0.0.1",
  port: 2525,
  ignoreTLS: true,
  auth: { user: username, pass: password },
});
for (const [subject, body] of Object.entries(samples)) {
  await transport.sendMail({ from, to, subject, text: body });
  console.log(`   sent sample: ${subject}`);
}
transport.close();
