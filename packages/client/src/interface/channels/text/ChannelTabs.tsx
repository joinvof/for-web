import { For, Show, createEffect, createMemo, on } from "solid-js";

import type { Channel } from "stoat.js";
import { styled } from "styled-system/jsx";

import { useNavigate } from "@revolt/routing";

import { orderedCategories } from "../../navigation/channels/ordering";

/**
 * Telegram-style strip of channel tabs shown above the chat in a server
 */
export function ChannelTabs(props: { channel: Channel }) {
  const navigate = useNavigate();
  let strip: HTMLDivElement | undefined;

  const channels = createMemo(() => {
    const server = props.channel.server;
    if (!server) return [];

    const byId = new Map(server.channels.map((ch) => [ch.id, ch]));
    return orderedCategories(
      server.categories,
      server.channels.map((ch) => ch.id),
    )
      .flatMap((category) => category.channelIds)
      .map((id) => byId.get(id))
      .filter((ch): ch is Channel => !!ch && ch.type === "TextChannel");
  });

  // keep the selected tab in view
  createEffect(
    on(
      () => props.channel.id,
      (id) =>
        requestAnimationFrame(() =>
          strip
            ?.querySelector(`[data-channel="${id}"]`)
            ?.scrollIntoView({ block: "nearest", inline: "center" }),
        ),
    ),
  );

  return (
    <Show when={channels().length > 1}>
      <Strip
        ref={strip}
        role="tablist"
        onWheel={(e) => {
          if (strip && Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
            strip.scrollLeft += e.deltaY;
          }
        }}
      >
        <For each={channels()}>
          {(ch) => (
            <Tab
              role="tab"
              type="button"
              data-channel={ch.id}
              aria-selected={ch.id === props.channel.id}
              data-active={ch.id === props.channel.id ? "" : undefined}
              onClick={() =>
                navigate(`/server/${ch.serverId}/channel/${ch.id}`)
              }
            >
              <span>{ch.name}</span>
              <Show when={ch.id !== props.channel.id && ch.unread}>
                <Show
                  when={ch.mentions?.size}
                  fallback={<Dot aria-label="unread" />}
                >
                  <Count>{ch.mentions!.size}</Count>
                </Show>
              </Show>
            </Tab>
          )}
        </For>
      </Strip>
    </Show>
  );
}

const Strip = styled("div", {
  base: {
    flexShrink: 0,
    display: "flex",
    gap: "2px",
    overflowX: "auto",
    overflowY: "hidden",
    scrollbarWidth: "none",
    marginInline: "calc(-1 * var(--gap-md))",
    paddingInline: "var(--gap-md)",
    borderBottom: "1px solid var(--md-sys-color-outline-variant)",
    "&::-webkit-scrollbar": { display: "none" },
  },
});

const Tab = styled("button", {
  base: {
    flexShrink: 0,
    display: "flex",
    alignItems: "center",
    gap: "6px",
    padding: "10px 12px 8px",
    border: "none",
    borderBottom: "2px solid transparent",
    background: "transparent",
    cursor: "pointer",
    whiteSpace: "nowrap",
    fontSize: "14px",
    fontWeight: 500,
    color: "var(--md-sys-color-on-surface-variant)",
    "&:hover": { color: "var(--md-sys-color-on-surface)" },
    "&[data-active]": {
      color: "var(--md-sys-color-primary)",
      borderBottomColor: "var(--md-sys-color-primary)",
      fontWeight: 600,
    },
  },
});

const Dot = styled("span", {
  base: {
    width: "7px",
    height: "7px",
    borderRadius: "50%",
    background: "var(--md-sys-color-primary)",
  },
});

const Count = styled("span", {
  base: {
    minWidth: "18px",
    height: "18px",
    padding: "0 5px",
    borderRadius: "9px",
    fontSize: "11px",
    fontWeight: 700,
    lineHeight: "18px",
    textAlign: "center",
    color: "white",
    background: "var(--md-sys-color-error)",
  },
});
