/**
 * VOF: messages that tag or answer the member and haven't been on screen yet.
 *
 * Opening a room marks it as read, which drops the server's list of mentions.
 * This keeps them until they are seen or the app closes, so the chat can offer
 * to jump to each one, also after leaving the room and coming back.
 */
import { createSignal } from "solid-js";

const [unseen, setUnseen] = createSignal<Record<string, string[]>>({});

const NONE: string[] = [];

/** Message ids in this room, oldest first */
export const unseenMentions = (channel: string) => unseen()[channel] ?? NONE;

export function addUnseenMentions(channel: string, ids: Iterable<string>) {
  setUnseen((now) => {
    const known = now[channel] ?? NONE;
    // ids are ULIDs, so sorting puts the oldest first
    const all = [...new Set([...known, ...ids])].sort();
    return all.length === known.length ? now : { ...now, [channel]: all };
  });
}

export function markMentionSeen(channel: string, id: string) {
  setUnseen((now) =>
    now[channel]?.includes(id)
      ? { ...now, [channel]: now[channel].filter((x) => x !== id) }
      : now,
  );
}

/** Forget them all */
export const clearUnseenMentions = () => setUnseen({});
