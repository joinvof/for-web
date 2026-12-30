import { afterEach, beforeEach, expect, test, vi } from "vitest";

import {
  addHeart,
  checkHearts,
  hasUnseenHeart,
  heartsOn,
  markHeartSeen,
  resetHearts,
  unseenHearts,
} from "./hearts";

const auth = () => ["X-Session-Token", "t"] as [string, string];
const post = (id: string, channel = "room") => ({ id, channel, fresh: 1 });

let answer: () => Promise<Response>;
const fetch = vi.fn((..._: unknown[]) => answer());
const says = (body: object) => {
  answer = async () => Response.json({ ok: true, on: true, ...body });
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("fetch", fetch);
  fetch.mockClear();
  resetHearts(auth);
});
afterEach(() => {
  resetHearts();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test("hearts by room, oldest first", async () => {
  says({ every: 60, posts: [post("2"), post("1"), post("3", "other")] });
  expect(await checkHearts()).toBe(60);
  expect(unseenHearts("room")).toEqual(["1", "2"]);
  expect(unseenHearts("other")).toEqual(["3"]);
});

test("seen posts go away at once and are told together", async () => {
  says({ posts: [post("1"), post("2")] });
  await checkHearts();
  markHeartSeen("1");
  markHeartSeen("2");
  markHeartSeen("not mine");
  expect(unseenHearts("room")).toEqual([]);

  // an older answer doesn't bring them back
  await checkHearts();
  expect(unseenHearts("room")).toEqual([]);

  says({ posts: [] });
  await vi.advanceTimersByTimeAsync(2000);
  expect(fetch).toHaveBeenCalledTimes(3);
  expect(fetch.mock.lastCall![0]).toBe("/vof-hearts/seen");
  expect(fetch.mock.lastCall![1]).toMatchObject({ body: '{"ids":["1","2"]}' });
});

test("telling fails: they stay away and are told next time", async () => {
  says({ posts: [post("1"), post("2")] });
  await checkHearts();
  markHeartSeen("1");
  answer = () => Promise.reject(new Error("offline"));
  await vi.advanceTimersByTimeAsync(2000);
  says({ posts: [post("1"), post("2")] });
  await checkHearts();
  expect(unseenHearts("room")).toEqual(["2"]);
  markHeartSeen("2");
  await vi.advanceTimersByTimeAsync(2000);
  expect(fetch.mock.lastCall![1]).toMatchObject({ body: '{"ids":["1","2"]}' });
});

test("a reaction while the app is open", async () => {
  addHeart("room", "1");
  expect(hasUnseenHeart("1")).toBe(false); // switched off, or not installed
  says({ posts: [] });
  await checkHearts();
  addHeart("room", "1");
  addHeart("room", "1");
  expect(unseenHearts("room")).toEqual(["1"]);
});

test("not installed, switched off, or someone else signed in", async () => {
  answer = async () => new Response("<html>");
  expect(await checkHearts()).toBe(300);
  expect(heartsOn()).toBe(false);

  says({ posts: [post("1")] });
  await checkHearts();
  says({ on: false });
  await checkHearts();
  expect(heartsOn()).toBe(false);
  expect(unseenHearts("room")).toEqual([]);

  says({ posts: [post("1")] });
  const late = checkHearts();
  resetHearts(auth);
  await late;
  expect(unseenHearts("room")).toEqual([]);
});
