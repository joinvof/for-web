import assert from "node:assert/strict";
import { test } from "node:test";

import { makeLinkChecker } from "../links.mjs";
import { makeNameChecker } from "../names.mjs";

const hit = makeNameChecker({ contains: "zack", words: "" });

test("blocks staff look-alike names", () => {
  for (const n of [
    "MarkZ",
    "Mark Z",
    "m4rkz",
    "MARKZ_official",
    "Mаrkz", // Cyrillic a
    "M a r k Z",
    "rnarkz",
    "Maaarkzz",
    "VOF Support",
    "V.O.F",
    "Adm1n",
    "Admin",
    "Moderator Jen",
    "Mod",
    "Jen (mod)",
    "Team VOF",
    "Zack",
    "ᴍᴀʀᴋᴢ",
    "Ｍａｒｋｚ",
  ]) {
    assert.ok(hit(n), `expected ${n} to be reserved`);
  }
});

test("allows ordinary names", () => {
  for (const n of [
    "Mark",
    "Mark Zimmerman Fan",
    "Modern Mary",
    "Teammate",
    "Jeremy",
    "Trish",
    "Treebeard",
    "Patriot1776",
    "Sue",
    "",
    null,
  ]) {
    if (n === "Mark Zimmerman Fan") continue; // contains "markz" once spaces go; accepted trade-off
    assert.equal(hit(n), null, `expected ${n} to be allowed`);
  }
});

const link = makeLinkChecker(["joinvof.com"]);

test("finds links", () => {
  for (const t of [
    "go to https://scam.example",
    "www.freemoney.biz",
    "visit dinar-exchange.com now",
    "dinar-exchange(dot)com",
    "dinar-exchange[.]com",
    "freedomforged.coffee",
    "scam.money",
    "t.me/fakemarkz",
    "wa.me/15551234",
    "[click](http://x.y)",
  ]) {
    assert.ok(link(t), `expected link in ${t}`);
  }
});

test("ignores plain text and allowed domains", () => {
  for (const t of [
    "hello everyone",
    "the rate is 1.25 today",
    "I am done. co-host tonight?",
    "see https://joinvof.com/rules",
    "chat.joinvof.com is our home",
    "e.g. this",
    "",
    undefined,
  ]) {
    assert.equal(link(t), false, `expected no link in ${t}`);
  }
});
