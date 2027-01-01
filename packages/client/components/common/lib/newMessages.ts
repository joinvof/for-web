/**
 * VOF: the member's own posts never count as new. The chat server only knows
 * how far someone has read from what the app tells it, and doesn't count
 * posting as reading.
 */
import { decodeTime, ulid } from "ulid";

interface Post {
  id: string;
  authorId?: string;
}

/**
 * Find where the new messages start
 * @param posts Loaded messages, newest first
 * @param lastRead Last message the member read
 * @param self The member
 * @returns Id of the oldest new message from someone else, null if the member
 * wrote everything since, or undefined if there is nothing newer
 */
export function firstNew(
  posts: Post[],
  lastRead: string | undefined,
  self: string | undefined,
): string | null | undefined {
  if (!lastRead) return undefined;

  let found: string | null | undefined;
  for (const post of posts) {
    // ids are ULIDs, so lexicographic order is chronological
    if (post.id <= lastRead) break;
    if (post.authorId !== self) found = post.id;
    else found ??= null;
  }
  return found;
}

/** An id from just before this message, to put the read mark in front of it */
export const idBefore = (id: string) => ulid(decodeTime(id) - 1);

interface Room {
  unread: boolean;
  ack(message: string): unknown;
}

/**
 * Move the member's read mark past the post they just made, also on the server.
 * Not if there is something they haven't read, as that would skip it.
 */
export function readOwnPost(room: Room | undefined, id: string) {
  if (room && !room.unread) void room.ack(id);
}
