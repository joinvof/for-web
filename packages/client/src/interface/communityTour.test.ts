import { afterEach, expect, test, vi } from "vitest";

import { boldParts, fetchCommunityTour } from "./communityTour";

afterEach(() => vi.unstubAllGlobals());

const get = (reply: () => Promise<Response>) => {
  const fetch = vi.fn(reply);
  vi.stubGlobal("fetch", fetch);
  return fetchCommunityTour("https://x/api", ["X-Session-Token", "t"]).then(
    (tour) => ({ tour, fetch }),
  );
};

test("a community's tour is used as sent", async () => {
  const sent = {
    server: "S",
    tour: { welcome: { title: "Hi", points: ["a"] } },
  };
  const { tour, fetch } = await get(async () => Response.json(sent));
  expect(tour).toEqual(sent);
  expect(fetch).toHaveBeenCalledWith(
    "https://x/api/vof/tour",
    expect.objectContaining({ headers: { "X-Session-Token": "t" } }),
  );
});

test("anything else means the standard tour", async () => {
  for (const reply of [
    async () => Response.json({ server: null, tour: null }),
    async () => new Response("<html>", { status: 404 }),
    async () => new Response("<html>"),
    async () =>
      Response.json({ server: "S", tour: { safe: { points: "no" } } }),
    async () => Response.json({ server: "S", tour: { welcome: null } }),
    async () => Promise.reject(new Error("offline")),
  ])
    expect((await get(reply)).tour).toBeUndefined();
});

test("bold parts", () => {
  expect(boldParts("**Never** pay. Tap **Report**.")).toEqual([
    { text: "Never", bold: true },
    { text: " pay. Tap ", bold: false },
    { text: "Report", bold: true },
    { text: ".", bold: false },
  ]);
});
