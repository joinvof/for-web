import { Show, createEffect } from "solid-js";

import { useClient } from "@revolt/client";
import { useNavigate } from "@revolt/routing";
import { useState } from "@revolt/state";

import { MessagesPage } from "./Messages";
import { setAllOpen } from "./channels/text/allFeed";
import { landingPath } from "./landing";

/**
 * VOF: where the app opens. There is no home page: members go straight to
 * their first server (the community), where they left off, or to its Community
 * Lounge the first time. Someone without a server sees their messages.
 */
export function HomePage() {
  const navigate = useNavigate();
  const client = useClient();
  const state = useState();

  const firstServer = () => state.ordering.orderedServers(client())[0];

  createEffect(() => {
    const first = firstServer();
    if (!first) return;

    // back where they left off; on the very first visit, the lounge
    const last = state.layout.getLastActiveServerPath(first.id);
    if (last.includes("/channel/")) {
      setAllOpen(false);
      navigate(last, { replace: true });
    } else {
      navigate(landingPath(first), { replace: true });
    }
  });

  // only without a server, because the messages page moves on by itself too
  return (
    <Show when={!firstServer()}>
      <MessagesPage />
    </Show>
  );
}
