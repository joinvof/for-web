import { afterEach, expect, test, vi } from "vitest";

import {
  type Auth,
  type PrayerCard,
  PrayerRefusal,
  checkPrayer,
  isPrayerRoom,
  keepOrder,
  onlyWallNews,
  prayerAsked,
  prayerPath,
  resetPrayer,
  setPraying,
} from "../../../components/common/lib/prayer";

const auth: Auth = ["X-Session-Token", "t"];
const me = { ok: true, canUse: true, staff: false, server: "S", room: "R" };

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
  resetPrayer();
});

test("the room the service names has the wall", async () => {
  answer(200, JSON.stringify(me));
  await checkPrayer(auth);
  expect(isPrayerRoom("R")).toBe(true);
  expect(isPrayerRoom("OTHER")).toBe(false);
  expect(prayerPath(7)).toBe("/server/S/channel/R?prayer=7");
});

test("without the service every room is a normal chat", async () => {
  answer(200, "<!doctype html>", "text/html");
  await checkPrayer(auth);
  expect(prayerAsked()).toBe(true);
  expect(isPrayerRoom("R")).toBe(false);
});

test("an answer for someone who signed out is dropped", async () => {
  answer(200, JSON.stringify(me));
  await checkPrayer(auth, () => false);
  expect(isPrayerRoom("R")).toBe(false);
});

test("a refusal is told in the service's words, a failure in ours", async () => {
  answer(409, JSON.stringify({ ok: false, reason: "own", message: "Yours" }));
  await expect(setPraying(auth, 1, true)).rejects.toThrow(PrayerRefusal);
  vi.stubGlobal("fetch", () => Promise.reject(new Error("offline")));
  await expect(setPraying(auth, 1, true)).rejects.toThrow("isn't answering");
});

test("cards stay where they are, and new ones go on top", () => {
  const cards = (...ids: number[]) => ids.map((id) => ({ id }) as PrayerCard);
  const ids = (list: PrayerCard[]) => list.map((card) => card.id);
  expect(ids(keepOrder(cards(3, 1, 2), cards(4, 1, 2, 3)))).toEqual([
    4, 3, 1, 2,
  ]);
  expect(ids(keepOrder(cards(3, 1, 2), cards(2, 3)))).toEqual([3, 2]);
  expect(ids(keepOrder([], cards(2, 3)))).toEqual([2, 3]);
});

test("only the bot's lines count as seen on the wall", () => {
  expect(onlyWallNews(["BOT", "BOT"], "BOT")).toBe(true);
  expect(onlyWallNews(["BOT", "ANN"], "BOT")).toBe(false);
  expect(onlyWallNews([], "BOT")).toBe(false);
  expect(onlyWallNews([undefined], undefined)).toBe(false);
});
