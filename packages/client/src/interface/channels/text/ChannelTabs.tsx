import { For, Show, createEffect, createMemo, on } from "solid-js";

import type { Channel } from "stoat.js";
import { styled } from "styled-system/jsx";

import { useNavigate } from "@revolt/routing";
import { useState } from "@revolt/state";

import { orderedCategories } from "../../navigation/channels/ordering";

/**
 * Layout key remembering whether tabs sit on the left instead of on top
 */
const SIDE_KEY = "VOF_CHANNEL_TABS_SIDE";

/**
 * Telegram-style channel tabs: a strip above the chat, or a list on the
 * left that the member can switch to with the button at the start
 */
export function ChannelTabs(props: {
  channel: Channel;
  placement: "top" | "side";
}) {
  const navigate = useNavigate();
  const state = useState();
  let list: HTMLDivElement | undefined;

  const side = () => state.layout.getSectionState(SIDE_KEY, false);
  const visible = () => (props.placement === "side") === side();
  const toggle = () => state.layout.toggleSectionState(SIDE_KEY, false);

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
      () => [props.channel.id, visible()] as const,
      ([id, shown]) =>
        shown &&
        requestAnimationFrame(() =>
          list
            ?.querySelector(`[data-channel="${id}"]`)
            ?.scrollIntoView({ block: "nearest", inline: "nearest" }),
        ),
    ),
  );

  return (
    <Show when={visible() && channels().length > 1}>
      <Tabs
        ref={list}
        role="tablist"
        aria-orientation={props.placement === "side" ? "vertical" : undefined}
        placement={props.placement}
        onWheel={(e) => {
          if (
            props.placement === "top" &&
            list &&
            Math.abs(e.deltaY) > Math.abs(e.deltaX)
          ) {
            list.scrollLeft += e.deltaY;
          }
        }}
      >
        <Switcher
          type="button"
          placement={props.placement}
          title={side() ? "Show tabs on top" : "Show tabs on the left"}
          aria-label={side() ? "Show tabs on top" : "Show tabs on the left"}
          onClick={toggle}
        >
          <Show
            when={side()}
            fallback={
              <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden>
                <rect
                  x="3"
                  y="4"
                  width="18"
                  height="16"
                  rx="2"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2"
                />
                <path d="M9 4v16" stroke="currentColor" stroke-width="2" />
              </svg>
            }
          >
            <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden>
              <rect
                x="3"
                y="4"
                width="18"
                height="16"
                rx="2"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
              />
              <path d="M3 10h18" stroke="currentColor" stroke-width="2" />
            </svg>
            <span>Tabs on top</span>
          </Show>
        </Switcher>
        <For each={channels()}>
          {(ch) => (
            <Tab
              role="tab"
              type="button"
              placement={props.placement}
              data-channel={ch.id}
              aria-selected={ch.id === props.channel.id}
              data-active={ch.id === props.channel.id ? "" : undefined}
              onClick={() =>
                navigate(`/server/${ch.serverId}/channel/${ch.id}`)
              }
            >
              <Show
                when={props.placement === "side" && splitEmoji(ch.name)}
                fallback={<Name>{ch.name}</Name>}
              >
                {(parts) => (
                  <>
                    <Emoji>{parts()[0]}</Emoji>
                    <Name>{parts()[1]}</Name>
                  </>
                )}
              </Show>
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
      </Tabs>
    </Show>
  );
}

/**
 * Split a leading emoji off a channel name, Telegram-topic style
 */
function splitEmoji(name: string): [string, string] | undefined {
  const match = name.match(
    /^((?:\p{Extended_Pictographic}|\p{Regional_Indicator})[\uFE0F\u200D\p{Extended_Pictographic}\p{Regional_Indicator}\p{Emoji_Modifier}]*)\s*(.+)$/u,
  );
  return match ? [match[1], match[2]] : undefined;
}

const Emoji = styled("span", {
  base: { fontSize: "22px", lineHeight: 1 },
});

const Tabs = styled("div", {
  base: {
    flexShrink: 0,
    display: "flex",
    scrollbarWidth: "none",
    "&::-webkit-scrollbar": { display: "none" },
  },
  variants: {
    placement: {
      top: {
        gap: "2px",
        overflowX: "auto",
        overflowY: "hidden",
        marginInline: "calc(-1 * var(--gap-md))",
        paddingInline: "var(--gap-sm)",
        borderBottom: "1px solid var(--md-sys-color-outline-variant)",
      },
      side: {
        flexDirection: "column",
        gap: "2px",
        width: "96px",
        overflowY: "auto",
        overflowX: "hidden",
        padding: "var(--gap-sm)",
        margin: "0 var(--gap-md) var(--gap-md) 0",
        borderRadius: "var(--borderRadius-xl)",
        background: "var(--md-sys-color-surface-container-low)",
        _phone: { width: "84px" },
      },
    },
  },
});

const Switcher = styled("button", {
  base: {
    flexShrink: 0,
    display: "flex",
    alignItems: "center",
    gap: "8px",
    border: "none",
    background: "transparent",
    cursor: "pointer",
    color: "var(--md-sys-color-on-surface-variant)",
    fontSize: "12px",
    fontWeight: 600,
    "&:hover": { color: "var(--md-sys-color-primary)" },
  },
  variants: {
    placement: {
      top: { padding: "8px" },
      side: {
        flexDirection: "column",
        gap: "2px",
        padding: "8px 4px",
        marginBottom: "4px",
        fontSize: "11px",
        textAlign: "center",
        borderBottom: "1px solid var(--md-sys-color-outline-variant)",
      },
    },
  },
});

const Tab = styled("button", {
  base: {
    flexShrink: 0,
    display: "flex",
    alignItems: "center",
    gap: "6px",
    border: "none",
    background: "transparent",
    cursor: "pointer",
    fontSize: "14px",
    fontWeight: 500,
    color: "var(--md-sys-color-on-surface-variant)",
    "&:hover": { color: "var(--md-sys-color-on-surface)" },
    "&[data-active]": {
      color: "var(--md-sys-color-primary)",
      fontWeight: 600,
    },
  },
  variants: {
    placement: {
      top: {
        whiteSpace: "nowrap",
        padding: "10px 12px 8px",
        borderBottom: "2px solid transparent",
        "&[data-active]": {
          borderBottomColor: "var(--md-sys-color-primary)",
        },
      },
      side: {
        flexDirection: "column",
        textAlign: "center",
        gap: "4px",
        fontSize: "12px",
        lineHeight: 1.2,
        padding: "10px 4px",
        borderRadius: "var(--borderRadius-md)",
        "&:hover": { background: "var(--md-sys-color-surface-container)" },
        "&[data-active]": {
          background: "var(--md-sys-color-secondary-container)",
          boxShadow: "inset 3px 0 0 var(--md-sys-color-primary)",
          "& span": { color: "var(--md-sys-color-primary)" },
        },
      },
    },
  },
});

const Name = styled("span", {
  base: {
    minWidth: 0,
    overflow: "hidden",
    textOverflow: "ellipsis",
    overflowWrap: "anywhere",
  },
});

const Dot = styled("span", {
  base: {
    flexShrink: 0,
    width: "7px",
    height: "7px",
    borderRadius: "50%",
    background: "var(--md-sys-color-primary)",
  },
});

const Count = styled("span", {
  base: {
    flexShrink: 0,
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
