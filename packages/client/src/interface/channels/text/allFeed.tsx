import { For, Show, createSignal, onCleanup, onMount } from "solid-js";

import type { Channel, Message as MessageI, Server } from "stoat.js";
import { styled } from "styled-system/jsx";

import { Message } from "@revolt/app";
import { useClient } from "@revolt/client";
import { useNavigate } from "@revolt/routing";

/**
 * Whether the All tab is open. Starts open so members land on it,
 * like Telegram's "All" topic.
 */
const [allOpen, setAllOpen] = createSignal(
  // land on All, unless the app was opened straight to a channel
  !location.pathname.includes("/channel/"),
);
export { allOpen, setAllOpen };

/**
 * How many channels to load history from, and how much from each
 */
const CHANNELS_TO_LOAD = 15;
const PER_CHANNEL = 15;
const KEEP = 200;

/**
 * Telegram-style "All" feed: recent messages from every channel in the
 * server, each labelled with its channel and linking to the message
 */
export function AllFeed(props: { server: Server }) {
  const client = useClient();
  const navigate = useNavigate();

  const [messages, setMessages] = createSignal<MessageI[]>([]);
  const [loading, setLoading] = createSignal(true);

  const channels = () =>
    props.server.channels.filter(
      (ch) =>
        ch.type === "TextChannel" &&
        ch.havePermission("ViewChannel") &&
        ch.havePermission("ReadMessageHistory"),
    );

  function add(list: MessageI[]) {
    setMessages((prev) => {
      const byId = new Map(prev.map((m) => [m.id, m]));
      for (const m of list) byId.set(m.id, m);
      return [...byId.values()]
        .sort((a, b) => (a.id < b.id ? 1 : -1))
        .slice(0, KEEP);
    });
  }

  onMount(async () => {
    const recent = channels()
      .filter((ch) => ch.lastMessageId)
      .sort((a, b) => (a.lastMessageId! < b.lastMessageId! ? 1 : -1))
      .slice(0, CHANNELS_TO_LOAD);

    // a few at a time so we don't trip the rate limiter
    for (let i = 0; i < recent.length; i += 3) {
      const results = await Promise.allSettled(
        recent
          .slice(i, i + 3)
          .map((ch) =>
            ch
              .fetchMessagesWithUsers({ limit: PER_CHANNEL })
              .then((r) => r.messages),
          ),
      );

      for (const r of results) if (r.status === "fulfilled") add(r.value);
    }

    setLoading(false);
  });

  const onMessage = (message: MessageI) => {
    if (channels().some((ch) => ch.id === message.channelId)) add([message]);
  };

  const onDelete = (message: { id: string }) =>
    setMessages((prev) => prev.filter((m) => m.id !== message.id));

  onMount(() => {
    client().addListener("messageCreate", onMessage);
    client().addListener("messageDelete", onDelete);
  });

  onCleanup(() => {
    client().removeListener("messageCreate", onMessage);
    client().removeListener("messageDelete", onDelete);
  });

  const open = (message: MessageI) => {
    setAllOpen(false);
    navigate(
      `/server/${props.server.id}/channel/${message.channelId}/${message.id}`,
    );
  };

  return (
    <Feed>
      <Show when={!loading() && messages().length === 0}>
        <Empty>No messages yet.</Empty>
      </Show>
      <For each={messages()}>
        {(message) => (
          <Item>
            <Source type="button" onClick={() => open(message)}>
              {channelName(message.channel)}
              <span aria-hidden> ›</span>
            </Source>
            <Message message={message} />
          </Item>
        )}
      </For>
      <Show when={loading()}>
        <Empty>Loading recent messages…</Empty>
      </Show>
    </Feed>
  );
}

function channelName(channel: Channel | undefined) {
  return channel?.name ?? "channel";
}

const Feed = styled("div", {
  base: {
    flexGrow: 1,
    minHeight: 0,
    display: "flex",
    flexDirection: "column-reverse",
    overflowY: "auto",
    paddingBlock: "var(--gap-md)",
  },
});

const Item = styled("div", {
  base: {
    display: "flex",
    flexDirection: "column",
    paddingTop: "10px",
  },
});

const Source = styled("button", {
  base: {
    alignSelf: "flex-start",
    marginInlineStart: "60px",
    marginBottom: "-2px",
    padding: "2px 10px",
    border: "none",
    borderRadius: "999px",
    cursor: "pointer",
    fontSize: "12px",
    fontWeight: 600,
    color: "var(--md-sys-color-primary)",
    background: "var(--md-sys-color-surface-container-high)",
    "&:hover": { background: "var(--md-sys-color-surface-container-highest)" },
    _phone: { marginInlineStart: "8px" },
  },
});

const Empty = styled("div", {
  base: {
    padding: "24px",
    textAlign: "center",
    color: "var(--md-sys-color-on-surface-variant)",
  },
});
