import { createEffect, on, onCleanup } from "solid-js";

import type { Message } from "stoat.js";

import { useClient } from "@revolt/client";
import { addHeart, checkHearts, resetHearts } from "@revolt/common/lib/hearts";

/** Coming back to the app doesn't ask again this soon */
const REST_MS = 30_000;

/**
 * VOF: keeps the hearts on rooms right: asks when the app opens or comes back
 * into view, and once in a while in between
 */
export function HeartsHost() {
  const client = useClient();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let askedAt = 0;

  async function check() {
    clearTimeout(timer);
    askedAt = Date.now();
    const current = client();
    const seconds = await checkHearts();
    if (current !== client()) return;
    clearTimeout(timer);
    // spread out, so apps opened at the same moment don't all ask together
    timer = setTimeout(
      () => {
        // hidden apps ask when they come back into view
        if (document.visibilityState === "visible") void check();
      },
      seconds * 1000 * (0.8 + Math.random() * 0.4),
    );
  }

  const onVisible = () => {
    if (
      document.visibilityState === "visible" &&
      Date.now() - askedAt > REST_MS
    )
      void check();
  };
  document.addEventListener("visibilitychange", onVisible);

  createEffect(
    on(client, (current) => {
      const onReaction = (message: Message, userId: string) => {
        const me = current.user?.id;
        if (message.authorId === me && userId !== me)
          addHeart(message.channelId, message.id);
      };

      resetHearts(() => current.authenticationHeader as [string, string]);
      void check();
      current.addListener("messageReactionAdd", onReaction);
      onCleanup(() => current.removeListener("messageReactionAdd", onReaction));
    }),
  );

  onCleanup(() => {
    clearTimeout(timer);
    document.removeEventListener("visibilitychange", onVisible);
    resetHearts();
  });

  return null;
}
