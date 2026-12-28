import { readFileSync } from "node:fs";
import { expect, test, vi } from "vitest";

import {
  PRIVACY_DATE,
  TERMS_DATE,
  acceptedHeader,
  fetchToAccept,
} from "./accepted";

test.each([
  ["terms", TERMS_DATE],
  ["privacy", PRIVACY_DATE],
])("the recorded date matches the %s page", (page, date) => {
  const html = readFileSync(`public/legal/${page}.html`, "utf8");
  const shown = /Last updated (\w+ \d+, \d{4})/.exec(html)?.[1];
  expect(new Date(`${shown} UTC`).toISOString().slice(0, 10)).toBe(date);
});

test("the header has the format VOF Guard reads", () => {
  expect(acceptedHeader("adult")["x-vof-accepted"]).toMatch(
    /^adult; terms=\d{4}-\d{2}-\d{2}; privacy=\d{4}-\d{2}-\d{2}$/,
  );
});

test.each([
  [200, '{"ask":"adult"}', "adult"],
  [200, '{"ask":"teen"}', "teen"],
  [200, '{"ask":null}', undefined],
  [404, "not found", undefined], // VOF Guard isn't updated yet
  [200, "<html>", undefined],
])("HTTP %s %s asks for %s", async (status, body, ask) => {
  vi.stubGlobal("fetch", async () => new Response(body, { status }));
  expect(await fetchToAccept("https://x/api", ["X-Session-Token", "t"])).toBe(
    ask,
  );
});
