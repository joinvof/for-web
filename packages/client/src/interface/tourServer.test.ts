import { expect, test } from "vitest";

import { zuvomedTourServer } from "./tourServer";

const markz = { id: "01MA15BH5YSRENYH3VDMBNZ1YG", name: "MarkZ VOF" };
const zuvomed = { id: "zuvo", name: "ZuvoMed Community" };
const other = { id: "other", name: "The Clubhouse" };

test("ZuvoMed members get the ZuvoMed tour", () => {
  expect(zuvomedTourServer([zuvomed])).toBe(zuvomed);
  expect(zuvomedTourServer([other, zuvomed])).toBe(zuvomed);
});

test("everyone else keeps the standard tour", () => {
  expect(zuvomedTourServer([])).toBeUndefined();
  expect(zuvomedTourServer([markz])).toBeUndefined();
  expect(zuvomedTourServer([other])).toBeUndefined();
  expect(zuvomedTourServer([zuvomed, markz])).toBeUndefined();
});
