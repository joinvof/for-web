import { expect, test } from "vitest";

import { entryFiles, isNewVersion } from "./appVersion";

const page = (js: string, css: string) => `<!doctype html><head>
  <script type="module" crossorigin src="/assets/polyfills-AAAA.js"></script>
  <link rel="shortcut icon" type="image/png" href="/assets/icon-DX19.ico">
  <script type="module" crossorigin src="/assets/index-${js}.js"></script>
  <link rel="modulepreload" crossorigin href="/assets/markdown-BBBB.js">
  <link rel="stylesheet" crossorigin href="/assets/index-${css}.css">
</head>`;

const loaded = ["/assets/polyfills-AAAA.js", ...entryFiles(page("a_1", "b-1"))];

test("finds the main script and stylesheet", () => {
  expect(entryFiles(page("a_1", "b-1"))).toEqual([
    "/assets/index-a_1.js",
    "/assets/index-b-1.css",
  ]);
});

test("the same build is not an update", () => {
  expect(isNewVersion(page("a_1", "b-1"), loaded)).toBe(false);
});

test("a new script or a new stylesheet is an update", () => {
  expect(isNewVersion(page("a_2", "b-1"), loaded)).toBe(true);
  expect(isNewVersion(page("a_1", "b-2"), loaded)).toBe(true);
});

test("an error page while the server restarts is not an update", () => {
  expect(isNewVersion("<h1>502 Bad Gateway</h1>", loaded)).toBe(false);
  expect(isNewVersion("", loaded)).toBe(false);
});
