import { expect, test, vi } from "vitest";

import { firstNew, idBefore, readOwnPost } from "./newMessages";

const post = (id: string, authorId: string) => ({ id, authorId });

test("only my own posts since: nothing is new", () => {
  const posts = [post("04", "me"), post("03", "me"), post("02", "them")];
  expect(firstNew(posts, "02", "me")).toBeNull();
});

test("new messages start at someone else's, past my own", () => {
  const posts = [
    post("05", "them"),
    post("04", "me"),
    post("03", "them"),
    post("02", "me"),
    post("01", "them"),
  ];
  expect(firstNew(posts, "01", "me")).toBe("03");
});

test("the last message I read isn't new", () => {
  const posts = [post("02", "them"), post("01", "them")];
  expect(firstNew(posts, "01", "me")).toBe("02");
  expect(firstNew(posts, "02", "me")).toBeUndefined();
  expect(firstNew(posts, undefined, "me")).toBeUndefined();
});

test("marking a message as unread makes it the first new one", () => {
  const id = "01MB4R3NEG41XJ06Y92BZNPPBY";
  expect(idBefore(id) < id).toBe(true);
  expect(firstNew([post(id, "them")], idBefore(id), "me")).toBe(id);
});

test("posting marks the room as read, unless something is waiting", () => {
  const ack = vi.fn();
  readOwnPost({ unread: true, ack }, "01");
  readOwnPost(undefined, "01");
  expect(ack).not.toHaveBeenCalled();
  readOwnPost({ unread: false, ack }, "02");
  expect(ack).toHaveBeenCalledExactlyOnceWith("02");
});
