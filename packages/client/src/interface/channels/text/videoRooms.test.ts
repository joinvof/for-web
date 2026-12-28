import { afterEach, describe, expect, test, vi } from "vitest";

import {
  VideoRefusal,
  checkVideoRooms,
  clockLength,
  fetchRoom,
  isVideoRoom,
} from "./videoRooms";

const answer = (body: string, type: string, status = 200) =>
  vi.stubGlobal("fetch", () =>
    Promise.resolve(
      new Response(body, { status, headers: { "content-type": type } }),
    ),
  );

afterEach(() => vi.unstubAllGlobals());

describe("video rooms", () => {
  test("without the service, the app's own page comes back and no room has video", async () => {
    answer("<!doctype html>", "text/html");
    await checkVideoRooms();
    expect(isVideoRoom("A")).toBe(false);
  });

  test("asks again until the service answers", async () => {
    answer('{"ok":true,"channels":["A"]}', "application/json");
    await checkVideoRooms();
    expect(isVideoRoom("A")).toBe(true);
    expect(isVideoRoom("B")).toBe(false);
  });

  test("tells being refused from the service being down", async () => {
    const body = (reason: string) =>
      JSON.stringify({ ok: false, reason, message: "No" });
    answer(body("no_access"), "application/json", 403);
    await expect(fetchRoom(["x", "y"], "A")).rejects.toThrow(VideoRefusal);
    answer(body("error"), "application/json", 502);
    await expect(fetchRoom(["x", "y"], "A")).rejects.not.toBeInstanceOf(
      VideoRefusal,
    );
  });
});

test("clockLength", () => {
  expect(clockLength(5)).toBe("0:05");
  expect(clockLength(754)).toBe("12:34");
  expect(clockLength(5025)).toBe("1:23:45");
});
