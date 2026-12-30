import { beforeEach, expect, test } from "vitest";

import {
  addUnseenMentions,
  clearUnseenMentions,
  markMentionSeen,
  unseenMentions,
} from "./unseenMentions";

beforeEach(clearUnseenMentions);

test("oldest first, and each only once", () => {
  addUnseenMentions("room", ["03", "01"]);
  addUnseenMentions("room", ["02", "03"]);
  expect(unseenMentions("room")).toEqual(["01", "02", "03"]);
});

test("seen ones go away and don't touch the rest", () => {
  addUnseenMentions("room", ["01", "02"]);
  markMentionSeen("room", "01");
  markMentionSeen("room", "nope");
  markMentionSeen("other", "02");
  expect(unseenMentions("room")).toEqual(["02"]);
});

test("each room keeps its own", () => {
  addUnseenMentions("room", ["01"]);
  expect(unseenMentions("other")).toEqual([]);
  addUnseenMentions("other", ["02"]);
  expect(unseenMentions("other")).toEqual(["02"]);
  expect(unseenMentions("room")).toEqual(["01"]);
});
