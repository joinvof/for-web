import { expect, test } from "vitest";

import { likelyEmail } from "./emailTypo";

test("spots a mistyped provider", () => {
  for (const [typed, meant] of [
    ["ail.com", "aol.com"], // the one that locked a member out
    ["aol.ail", "aol.com"],
    ["aol.con", "aol.com"],
    ["aolcom", "aol.com"],
    ["gmial.com", "gmail.com"],
    ["gmail.co", "gmail.com"],
    ["gmai.con", "gmail.com"],
    ["gnail.com", "gmail.com"],
    ["yaho.com", "yahoo.com"],
    ["yahoo.cm", "yahoo.com"],
    ["hotmial.com", "hotmail.com"],
    ["outlok.com", "outlook.com"],
    ["iclould.com", "icloud.com"],
    ["comcast.ner", "comcast.net"],
    ["sbcgloble.net", "sbcglobal.net"],
    ["GMAIL.CON", "gmail.com"],
  ])
    expect(likelyEmail(`Pat.Doe+vof@${typed}`), typed).toBe(
      `Pat.Doe+vof@${meant}`,
    );
});

test("leaves real addresses alone", () => {
  for (const domain of [
    "gmail.com",
    "AOL.com",
    "mail.com",
    "email.com",
    "aim.com",
    "me.com",
    "gmx.com",
    "yahoo.co.uk",
    "yahoo.ca",
    "hotmail.co.uk",
    "outlook.com.au",
    "live.ca",
    "joinvof.com",
    "freedomforged.coffee",
    "example.org",
    "state.tx.us",
  ])
    expect(likelyEmail(`pat@${domain}`), domain).toBeUndefined();
});

test("ignores what isn't an email yet", () => {
  for (const text of ["", "pat", "pat@", "@aol.con"])
    expect(likelyEmail(text)).toBeUndefined();
});
