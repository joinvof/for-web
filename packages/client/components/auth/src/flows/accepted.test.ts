import { readFileSync } from "node:fs";
import { expect, test } from "vitest";

import { PRIVACY_DATE, TERMS_DATE, acceptedHeader } from "./accepted";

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
