import {
  type JSX,
  createContext,
  createEffect,
  on,
  onCleanup,
  onMount,
  useContext,
} from "solid-js";

import { Channel, Client, Message } from "stoat.js";

import { useClientLifecycle } from "@revolt/client";
import { State } from "@revolt/client/Controller";

type ChannelState = {
  messages: Message[];
  atStart: boolean;
  atEnd: boolean;
  scrollTop?: number;
};

const CacheContext = createContext<{
  manage(channel: Channel, state: ChannelState): void;
  unmanage(channel: Channel): ChannelState | void;
  // preload(channel: Channel): void; :: future optimisation feature
}>();

/**
 * Persistent message & channel state cache
 */
export function MessageCache(props: { client: Client; children: JSX.Element }) {
  const lifecycle = useClientLifecycle();
  const cache: Record<string, ChannelState> = {};

  // A deleted message can be announced again when the request that sent it returns
  const deletedIds = new Set<string>();

  /**
   * Handle incoming messages
   * @param message Message object
   */
  function onMessage(message: Message) {
    const entry = cache[message.channelId];
    if (entry?.atEnd && !deletedIds.has(message.id)) {
      entry.messages = [message, ...entry.messages].slice(0, 50);
    }
  }

  /**
   * Handle deleted messages
   */
  function onMessageDelete(message: { id: string; channelId: string }) {
    deletedIds.add(message.id);
    const entry = cache[message.channelId];
    if (entry) {
      entry.messages = entry.messages.filter((msg) => msg.id !== message.id);
    }
  }

  /**
   * Handle bulk-deleted messages
   */
  function onMessageDeleteBulk(
    messages: { id: string; channelId: string }[],
    channel?: { id: string },
  ) {
    for (const message of messages) deletedIds.add(message.id);

    const entry = channel && cache[channel.id];
    if (entry) {
      entry.messages = entry.messages.filter((msg) => !deletedIds.has(msg.id));
    }
  }

  // Add listener for messages
  onMount(() => {
    props.client.addListener("messageCreate", onMessage);
    props.client.addListener("messageDelete", onMessageDelete);
    props.client.addListener("messageDeleteBulk", onMessageDeleteBulk);
  });

  onCleanup(() => {
    props.client.removeListener("messageCreate", onMessage);
    props.client.removeListener("messageDelete", onMessageDelete);
    props.client.removeListener("messageDeleteBulk", onMessageDeleteBulk);
  });

  // Clear cache when we reconnect
  createEffect(
    on(
      () => lifecycle.lifecycle.state(),
      (state) => {
        if (state === State.Connected) {
          for (const key of Object.keys(cache)) {
            delete cache[key];
          }
        }
      },
      { defer: true },
    ),
  );

  return (
    <CacheContext.Provider
      value={{
        manage(channel, state) {
          cache[channel.id] = state;
        },
        unmanage(channel) {
          if (cache[channel.id]) {
            const state = cache[channel.id];
            delete cache[channel.id];
            return state;
          }
        },
      }}
    >
      {props.children}
    </CacheContext.Provider>
  );
}

export function useMessageCache() {
  return useContext(CacheContext);
}
