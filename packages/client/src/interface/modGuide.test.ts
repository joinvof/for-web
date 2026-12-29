import { afterEach, expect, test, vi } from "vitest";

import { fetchModGuide, parseGuideRequest } from "./modGuide";

afterEach(() => vi.unstubAllGlobals());

const answer = (status: number, body: unknown) =>
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(JSON.stringify(body), { status })),
  );

test("staff get the guide", async () => {
  answer(200, { server: "S1", html: "<p>Hi</p>" });
  expect(
    await fetchModGuide("https://x/api", ["X-Session-Token", "t"]),
  ).toEqual({ server: "S1", html: "<p>Hi</p>" });
  expect(fetch).toHaveBeenCalledWith("https://x/api/vof/mod-guide", {
    headers: { "X-Session-Token": "t" },
  });
});

test("no guide for others, for odd answers or when offline", async () => {
  const get = () => fetchModGuide("https://x/api", ["X-Session-Token", "t"]);
  answer(404, { type: "NotFound" });
  expect(await get()).toBeUndefined();
  answer(200, { server: "S1" });
  expect(await get()).toBeUndefined();
  vi.stubGlobal("fetch", () => Promise.reject(new Error("offline")));
  expect(await get()).toBeUndefined();
});

test("the guide can only ask to close or to open a room", () => {
  expect(parseGuideRequest({ vofModGuide: true, close: true })).toEqual({
    close: true,
  });
  expect(parseGuideRequest({ vofModGuide: true, open: "Staff" })).toEqual({
    open: "Staff",
  });
  for (const other of [null, "close", { close: true }, { vofModGuide: true }])
    expect(parseGuideRequest(other)).toBeUndefined();
});
