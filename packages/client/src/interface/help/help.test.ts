import { readFileSync } from "node:fs";
import { afterEach, expect, test, vi } from "vitest";

import {
  type Auth,
  HelpRefusal,
  canGetHelp,
  checkHelp,
  helpWindowOpen,
  isHelpDesk,
  openGetHelp,
  openTicket,
  resetHelp,
  unreadHelp,
} from "../../../components/common/lib/help";

const auth: Auth = ["X-Session-Token", "t"];
const me = {
  ok: true,
  canAsk: true,
  server: "S1",
  desk: "ROOM",
  maxOpen: 2,
  keepDays: 90,
  tickets: [
    { id: 1, unread: true },
    { id: 2, unread: false },
  ],
};

const answer = (status: number, body: string, type = "application/json") =>
  vi.stubGlobal(
    "fetch",
    vi.fn(
      async () =>
        new Response(body, { status, headers: { "content-type": type } }),
    ),
  );

afterEach(() => {
  vi.unstubAllGlobals();
  resetHelp();
});

test("the buttons show in the server whose staff answer", async () => {
  answer(200, JSON.stringify(me));
  await checkHelp(auth);
  expect(canGetHelp()).toBe(true);
  expect(canGetHelp("S1")).toBe(true);
  expect(canGetHelp("OTHER")).toBe(false);
  expect(isHelpDesk("ROOM")).toBe(true);
  expect(unreadHelp()).toBe(1);
});

test("no buttons without the service, where the app's own page answers", async () => {
  answer(200, "<!doctype html>", "text/html");
  await checkHelp(auth);
  expect(canGetHelp()).toBe(false);
  expect(isHelpDesk("ROOM")).toBe(false);
});

test("nothing stays when someone else signs in", async () => {
  answer(200, JSON.stringify(me));
  await checkHelp(auth);
  openGetHelp();
  resetHelp();
  expect(helpWindowOpen()).toBe(false);
  expect(canGetHelp()).toBe(false);

  // an answer meant for the one before comes too late
  await checkHelp(auth, () => false);
  expect(canGetHelp()).toBe(false);
});

test("a refusal is told in the service's words, a failure in ours", async () => {
  const send = () => openTicket(auth, "other", { text: "Hi", images: [] });
  answer(
    409,
    JSON.stringify({ ok: false, reason: "too_many_open", message: "Two max" }),
  );
  await expect(send()).rejects.toThrow(HelpRefusal);
  await expect(send()).rejects.toThrow("Two max");
  vi.stubGlobal("fetch", () => Promise.reject(new Error("offline")));
  await expect(send()).rejects.toThrow("Help isn't answering right now");
});

test("the pages offered for a topic exist", () => {
  const source = readFileSync("src/interface/help/topics.tsx", "utf8");
  const links = [...source.matchAll(/href: "([^"#]+)(?:#([^"]+))?"/g)];
  expect(links.length).toBeGreaterThan(5);
  for (const [, page, anchor] of links) {
    const html = readFileSync(`public${page}`, "utf8");
    if (anchor) expect(html, `${page}#${anchor}`).toContain(`id="${anchor}"`);
  }
});
