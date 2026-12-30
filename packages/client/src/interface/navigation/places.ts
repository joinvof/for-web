import { createEffect, createMemo, onCleanup } from "solid-js";

import { useClient } from "@revolt/client";
import { unseenHearts } from "@revolt/common/lib/hearts";
import Instance from "@revolt/instance/Instance";
import { useLocation, useSmartParams } from "@revolt/routing";
import { useState } from "@revolt/state";

/**
 * VOF: page listing the member's conversations
 */
export const MESSAGES_PATH = "/messages";

/**
 * How often, and how many times, to retry moving the phone drawer while it is
 * still busy with its previous slide
 */
const DRAWER_RETRY_MS = 50;
const DRAWER_RETRIES = 10;

/**
 * VOF: the main places of the app (Rooms, Messages, Friends): where each one
 * leads, which one is open, and how much is waiting there. Shared by the icon
 * bar on computers and the bottom bar on phones.
 */
export function usePlaces() {
  const state = useState();
  const client = useClient();
  const location = useLocation();
  const params = useSmartParams();

  /** Which place the member is in */
  const current = () => {
    const path = Instance.relPath(location.pathname);
    if (params().serverId) return "rooms";
    if (path.startsWith("/discover")) return undefined;
    return path === "/friends" ? "friends" : "messages";
  };

  /** Conversations with something new, leaving out muted ones */
  const unreadMessages = createMemo(
    () =>
      state.ordering
        .orderedConversations(client())
        .filter(
          (channel) =>
            channel.unread && !state.notifications.isChannelMuted(channel),
        ).length,
  );

  /** Rooms where someone tagged or answered the member */
  const roomMentions = createMemo(
    () =>
      state.ordering
        .orderedServers(client())
        .flatMap((server) => server.channels)
        .filter(
          (channel) =>
            channel.mentions?.size &&
            !state.notifications.isChannelMuted(channel),
        ).length,
  );

  /** Rooms where the member's posts got new reactions */
  const roomHearts = createMemo(
    () =>
      state.ordering
        .orderedServers(client())
        .flatMap((server) => server.channels)
        .filter(
          (channel) =>
            unseenHearts(channel.id).length &&
            !state.notifications.isChannelMuted(channel),
        ).length,
  );

  /** Friend requests waiting for an answer */
  const friendRequests = createMemo(
    () =>
      client().users.filter((user) => user.relationship === "Incoming").length,
  );

  /** The conversation opened last, otherwise the most recent one */
  const conversationPath = () => {
    const conversations = state.ordering.orderedConversations(client());
    const last = state.layout.getLastConversation();
    const channel =
      conversations.find((channel) => channel.id === last) ?? conversations[0];
    return channel ? `/channel/${channel.id}` : MESSAGES_PATH;
  };

  /** Where the member left off in the server they were in last */
  const roomsPath = () => {
    const servers = state.ordering.orderedServers(client());
    const last = state.layout.getLastServer();
    const server = servers.find((server) => server.id === last) ?? servers[0];
    return server ? state.layout.getLastActiveServerPath(server.id) : "/";
  };

  return {
    current,
    roomMentions,
    roomHearts,
    unreadMessages,
    friendRequests,
    conversationPath,
    roomsPath,
  };
}

/**
 * VOF: slide the phone drawer to the menu or to the page. The drawer ignores
 * requests while it is sliding, so quick taps have to be tried again.
 */
export function useSlideTo() {
  const state = useState();
  let timer: ReturnType<typeof setTimeout> | undefined;

  const slideTo = (side: "menu" | "page", retries = DRAWER_RETRIES) => {
    clearTimeout(timer);
    const drawer = state.appDrawer();
    if (!drawer || drawer.setShown(side === "page") || !retries) return;
    timer = setTimeout(() => slideTo(side, retries - 1), DRAWER_RETRY_MS);
  };

  onCleanup(() => clearTimeout(timer));
  return slideTo;
}

/**
 * VOF: remember the server and conversation the member is looking at
 */
export function useRememberPlace() {
  const state = useState();
  const location = useLocation();

  createEffect(() => state.layout.rememberPlace(location.pathname));
}
