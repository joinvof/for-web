import {
  For,
  Show,
  createEffect,
  createMemo,
  createSignal,
  on,
  onCleanup,
} from "solid-js";

import type { Channel } from "stoat.js";
import { styled } from "styled-system/jsx";
import { ulid } from "ulid";

import { ChannelContextMenu } from "@revolt/app";
import { unseenHearts } from "@revolt/common/lib/hearts";
import { useNavigate } from "@revolt/routing";
import { useState } from "@revolt/state";
import { HeartBadge, MentionBadge } from "@revolt/ui";
import { Symbol } from "@revolt/ui/components/utils/Symbol";
import { floating } from "@revolt/ui/directives";

import { hasModGuide, openModGuide } from "../../ModGuideButton";
import {
  isStaffCategory,
  orderedCategories,
  placeStaffCategory,
  seesStaffSection,
} from "../../navigation/channels/ordering";

import { allOpen, setAllOpen } from "./allFeed";
import { usePrimarySidebar } from "./channelTabsLayout";

/**
 * Layout key remembering whether tabs sit on the left instead of on top
 */
const SIDE_KEY = "VOF_CHANNEL_TABS_SIDE";

/**
 * Layout key for showing the admin pin buttons
 */
const EDIT_PINS_KEY = "VOF_CHANNEL_TABS_EDIT_PINS";

/**
 * Layout key remembering whether the staff box among the tabs is open
 */
const STAFF_KEY = "VOF_CHANNEL_TABS_STAFF";

/**
 * Channels in a category named "Pinned" are pinned for everyone
 */
const isPinned = (title: string) => /\bpinned\b/i.test(title);

/**
 * VOF: the "General" channel always sits right below the pinned group
 */
const isGeneral = (name: string) => /(^|[^\p{L}])general$/iu.test(name.trim());

/**
 * Emoji with an animated version bundled in public/emoji-anim
 * (Noto Emoji Animation by Google, CC BY 4.0)
 */
const ANIMATED = new Set([
  "1f308",
  "1f30e",
  "1f331",
  "1f33f",
  "1f354",
  "1f382",
  "1f3ac",
  "1f3af",
  "1f3b6",
  "1f407",
  "1f415",
  "1f43e",
  "1f440",
  "1f49a",
  "1f4a1",
  "1f4ac",
  "1f4b8",
  "1f4c8",
  "1f4da",
  "1f4e3",
  "1f4fa",
  "1f514",
  "1f525",
  "1f52e",
  "1f54a",
  "1f5f3",
  "1f608",
  "1f64f",
  "1f697",
  "1f6a8",
  "1f911",
  "1f91d",
  "1f92c",
  "1f932",
  "1f942",
  "1f985",
  "1f9d0",
  "1f9e0",
  "1fa7a",
  "1fa99",
  "2615",
  "26a0",
  "2705",
  "2708",
]);

/**
 * Emoji code as used by the animated file names
 */
function emojiCode(emoji: string) {
  return [...emoji]
    .filter((c) => c !== "\uFE0F")
    .map((c) => c.codePointAt(0)!.toString(16))
    .join("_");
}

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
  const primarySidebar = usePrimarySidebar();
  let list: HTMLDivElement | undefined;

  // which ends of the tab list have more tabs out of view
  const [moreBefore, setMoreBefore] = createSignal(false);
  const [moreAfter, setMoreAfter] = createSignal(false);

  const measure = () => {
    if (!list) return;
    const [at, shown, total] =
      props.placement === "side"
        ? [list.scrollTop, list.clientHeight, list.scrollHeight]
        : [list.scrollLeft, list.clientWidth, list.scrollWidth];
    setMoreBefore(at > 1);
    setMoreAfter(at + shown < total - 1);
  };

  const resizeObserver = new ResizeObserver(measure);
  onCleanup(() => resizeObserver.disconnect());

  /**
   * Move most of a screen back (-1) or on (1), for members without a
   * wheel or touchpad
   */
  const page = (direction: -1 | 1) =>
    list?.scrollBy({
      ...(props.placement === "side"
        ? { top: direction * list.clientHeight * 0.7 }
        : { left: direction * list.clientWidth * 0.7 }),
      behavior: "smooth",
    });

  /**
   * Keep swipes on the tabs from opening the phone's slide-out menu
   */
  const attachList = (el: HTMLDivElement) => {
    list = el;
    resizeObserver.disconnect();
    resizeObserver.observe(el);
    el.addEventListener("scroll", measure, { passive: true });
    el.addEventListener("touchstart", (e) => e.stopPropagation(), {
      passive: true,
    });
  };

  const side = () => state.layout.getSectionState(SIDE_KEY, false);
  const visible = () =>
    (props.placement === "side") === side() && !primarySidebar.replacesTabs();
  const toggle = () => state.layout.toggleSectionState(SIDE_KEY, false);

  // admins switch pin editing on when they want to change the pinned set
  const editingPins = () => state.layout.getSectionState(EDIT_PINS_KEY, false);
  const toggleEditPins = () =>
    state.layout.toggleSectionState(EDIT_PINS_KEY, false);

  /**
   * VOF: staff get their own rooms in a box of their own, in server order.
   * Pinned channels (those in a category named "Pinned") stay first in server order, the same for everyone. The rest
   * follow with the most recently active channel on top, like Telegram.
   */
  const groups = createMemo(() => {
    const server = props.channel.server;
    if (!server) return { pinned: [], recent: [], staff: [] };

    const byId = new Map(server.channels.map((ch) => [ch.id, ch]));
    const pick = (ids: string[]) =>
      ids
        .map((id) => byId.get(id))
        .filter((ch): ch is Channel => !!ch && ch.type === "TextChannel");

    const categories = placeStaffCategory(
      orderedCategories(
        server.categories,
        server.channels.map((ch) => ch.id),
      ),
      seesStaffSection(server),
    );
    const staffCategory = categories.find(isStaffCategory);

    const pinned = pick(
      categories
        .filter((category) => isPinned(category.title))
        .flatMap((category) => category.channelIds),
    );
    const recent = pick(
      categories
        .filter(
          (category) => !isPinned(category.title) && category !== staffCategory,
        )
        .flatMap((category) => category.channelIds),
    )
      .map((ch, index) => ({ ch, index }))
      .sort((a, b) => {
        const ga = isGeneral(a.ch.name ?? "");
        const gb = isGeneral(b.ch.name ?? "");
        if (ga !== gb) return ga ? -1 : 1;
        const x = a.ch.lastMessageId ?? "";
        const y = b.ch.lastMessageId ?? "";
        if (x !== y) return x < y ? 1 : -1;
        return a.index - b.index;
      })
      .map(({ ch }) => ch);

    return {
      pinned,
      recent,
      staff: pick(staffCategory?.channelIds ?? []),
    };
  });

  const hasGuide = () => hasModGuide(props.channel.serverId);

  // folded until opened, since the whole box would push the other rooms away
  const staffOpen = () => state.layout.getSectionState(STAFF_KEY, false);
  const toggleStaff = () => state.layout.toggleSectionState(STAFF_KEY, false);

  /** The room whose chat is open, and not the All tab in front of it */
  const reading = (ch: Channel) => !allOpen() && ch.id === props.channel.id;

  const hearts = (ch: Channel) =>
    !reading(ch) &&
    !state.notifications.isChannelMuted(ch) &&
    unseenHearts(ch.id).length > 0;

  /** Folded, the box only keeps the room being read */
  const staffTabs = () =>
    staffOpen()
      ? groups().staff
      : groups().staff.filter((ch) => ch.id === props.channel.id);

  /** Staff rooms with something new, out of view because the box is folded */
  const staffWaiting = () =>
    staffOpen() ? [] : groups().staff.filter((ch) => !reading(ch) && ch.unread);
  const staffMentions = () =>
    staffWaiting().reduce((sum, ch) => sum + (ch.mentions?.size ?? 0), 0);

  const count = () =>
    groups().staff.length + groups().pinned.length + groups().recent.length;

  // keep the selected tab in view
  createEffect(
    on(
      () => [allOpen() ? "all" : props.channel.id, visible()] as const,
      ([id, shown]) =>
        shown &&
        requestAnimationFrame(() =>
          list
            ?.querySelector(`[data-channel="${id}"]`)
            ?.scrollIntoView({ block: "nearest", inline: "nearest" }),
        ),
    ),
  );

  // tabs coming, going or being renamed changes how far the strip scrolls
  createEffect(
    on(
      () =>
        [
          hasGuide(),
          ...[...staffTabs(), ...groups().pinned, ...groups().recent].map(
            (ch) => ch.name,
          ),
        ].join(),
      () => requestAnimationFrame(measure),
    ),
  );

  const canPin = () => !!props.channel.server?.havePermission("ManageChannel");

  /**
   * Move a channel into (or out of) the "📌 Pinned" category for everyone
   */
  const togglePin = (ch: Channel) => {
    const server = ch.server;
    if (!server) return;

    const wasPinned = groups().pinned.some((p) => p.id === ch.id);
    const categories = (server.categories ?? []).map((category) => ({
      ...category,
      channels: category.channels.filter((id) => id !== ch.id),
    }));

    if (!wasPinned) {
      let pinned = categories.find((category) => isPinned(category.title));
      if (!pinned) {
        pinned = { id: ulid(), title: "\u{1F4CC} Pinned", channels: [] };
        categories.unshift(pinned);
      }
      pinned.channels.push(ch.id);
    }

    server.edit({ categories });
  };

  const renderTab = (ch: Channel, staff = false) => (
    <Tab
      role="tab"
      type="button"
      placement={props.placement}
      data-channel={ch.id}
      data-unread={!reading(ch) && ch.unread ? "" : undefined}
      // `use:` directives do nothing on styled components, so attach by ref
      ref={(el: HTMLButtonElement) =>
        floating(el, () => ({
          contextMenu: () => <ChannelContextMenu channel={ch} />,
        }))
      }
      aria-selected={!allOpen() && ch.id === props.channel.id}
      data-active={!allOpen() && ch.id === props.channel.id ? "" : undefined}
      onClick={() => {
        setAllOpen(false);
        navigate(`/server/${ch.serverId}/channel/${ch.id}`);
      }}
    >
      <Show
        when={splitEmoji(ch.name)}
        fallback={<Name class="vof-tab-name">{ch.name}</Name>}
      >
        {(parts) => (
          <>
            <Emoji placement={props.placement}>
              <Show
                when={ANIMATED.has(emojiCode(parts()[0]))}
                fallback={parts()[0]}
              >
                <img
                  src={`/emoji-anim/${emojiCode(parts()[0])}.webp`}
                  alt={parts()[0]}
                  loading="lazy"
                  draggable={false}
                />
              </Show>
            </Emoji>
            <Name class="vof-tab-name">{parts()[1]}</Name>
          </>
        )}
      </Show>
      <Show when={canPin() && editingPins() && !staff}>
        <PinButton
          role="button"
          tabIndex={-1}
          data-pinned={
            groups().pinned.some((p) => p.id === ch.id) ? "" : undefined
          }
          title={
            groups().pinned.some((p) => p.id === ch.id)
              ? "Unpin for everyone"
              : "Pin for everyone"
          }
          onClick={(e) => {
            e.stopPropagation();
            togglePin(ch);
          }}
        >
          <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden>
            <path
              fill="currentColor"
              d="M16 3H8v2h1v6l-3 3v2h5v5l1 1 1-1v-5h5v-2l-3-3V5h1z"
            />
          </svg>
        </PinButton>
      </Show>
      <Show when={hearts(ch)}>
        <HeartBadge />
      </Show>
      <Show when={!reading(ch) && ch.unread}>
        <Show when={ch.mentions?.size} fallback={<Dot aria-label="unread" />}>
          <MentionBadge count={ch.mentions!.size} />
        </Show>
      </Show>
    </Tab>
  );

  return (
    <Show when={visible() && count() > 1}>
      <Tabs placement={props.placement}>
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
        <Show when={canPin()}>
          <Switcher
            type="button"
            placement={props.placement}
            data-on={editingPins() ? "" : undefined}
            title={editingPins() ? "Done editing pins" : "Edit pinned channels"}
            aria-pressed={editingPins()}
            onClick={toggleEditPins}
          >
            <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden>
              <path
                fill="currentColor"
                d="M16 3H8v2h1v6l-3 3v2h5v5l1 1 1-1v-5h5v-2l-3-3V5h1z"
              />
            </svg>
            <Show when={props.placement === "side"}>
              <span>{editingPins() ? "Done" : "Edit pins"}</span>
            </Show>
          </Switcher>
        </Show>
        <Show when={moreBefore()}>
          <PageArrow
            placement={props.placement}
            direction={-1}
            onClick={() => page(-1)}
          />
        </Show>
        <List
          ref={attachList}
          role="tablist"
          aria-orientation={
            props.placement === "side" ? "vertical" : "horizontal"
          }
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
          <Tab
            role="tab"
            type="button"
            placement={props.placement}
            data-channel="all"
            aria-selected={allOpen()}
            data-active={allOpen() ? "" : undefined}
            onClick={() => setAllOpen(true)}
          >
            <Emoji placement={props.placement}>
              <img
                src="/emoji-anim/1f4ac.webp"
                alt="\u{1F4AC}"
                draggable={false}
              />
            </Emoji>
            <Name class="vof-tab-name">All</Name>
          </Tab>
          <Show when={groups().staff.length || hasGuide()}>
            <Staff placement={props.placement} aria-label="Staff">
              <Tab
                type="button"
                placement={props.placement}
                aria-expanded={staffOpen()}
                title={staffOpen() ? "Hide staff rooms" : "Show staff rooms"}
                onClick={toggleStaff}
              >
                <StaffLabel>
                  Staff
                  <Chevron
                    viewBox="0 0 24 24"
                    aria-hidden
                    // points at the rooms while they are folded away
                    data-side={props.placement === "side" ? "" : undefined}
                    data-open={staffOpen() ? "" : undefined}
                  >
                    <path
                      d="M9 5l7 7-7 7"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="3"
                    />
                  </Chevron>
                </StaffLabel>
                <Show when={staffWaiting().length}>
                  <Show
                    when={staffMentions()}
                    fallback={<Dot aria-label="unread" />}
                  >
                    <MentionBadge count={staffMentions()} />
                  </Show>
                </Show>
              </Tab>
              <Show when={staffOpen() && hasGuide()}>
                <Tab
                  type="button"
                  placement={props.placement}
                  onClick={openModGuide}
                >
                  <Emoji placement={props.placement}>
                    <Symbol size={props.placement === "side" ? 24 : 18}>
                      shield_person
                    </Symbol>
                  </Emoji>
                  <Name class="vof-tab-name">Mod Guide</Name>
                </Tab>
              </Show>
              <For each={staffTabs()}>{(ch) => renderTab(ch, true)}</For>
            </Staff>
          </Show>
          <Show when={groups().pinned.length}>
            <Pinned placement={props.placement} aria-label="Pinned channels">
              <PinMark aria-hidden>
                <svg viewBox="0 0 24 24" width="12" height="12">
                  <path
                    fill="currentColor"
                    d="M16 3H8v2h1v6l-3 3v2h5v5l1 1 1-1v-5h5v-2l-3-3V5h1z"
                  />
                </svg>
              </PinMark>
              <For each={groups().pinned}>{(ch) => renderTab(ch)}</For>
            </Pinned>
          </Show>
          <For each={groups().recent}>{(ch) => renderTab(ch)}</For>
        </List>
        <Show when={moreAfter()}>
          <PageArrow
            placement={props.placement}
            direction={1}
            onClick={() => page(1)}
          />
        </Show>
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
  base: {
    flexShrink: 0,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    lineHeight: 1,
    "& img": { width: "100%", height: "100%", objectFit: "contain" },
  },
  variants: {
    placement: {
      top: { width: "18px", height: "18px", fontSize: "16px" },
      side: {
        width: "28px",
        height: "28px",
        fontSize: "24px",
        _phone: { width: "24px", height: "24px", fontSize: "20px" },
      },
    },
  },
});

const PinButton = styled("span", {
  base: {
    position: "absolute",
    top: "2px",
    right: "2px",
    display: "flex",
    padding: "3px",
    borderRadius: "50%",
    color: "var(--md-sys-color-on-surface-variant)",
    background: "var(--md-sys-color-surface-container-highest)",
    "&:hover": { color: "var(--md-sys-color-primary)" },
    "&[data-pinned]": { color: "var(--md-sys-color-primary)" },
  },
});

const Tabs = styled("div", {
  base: {
    flexShrink: 0,
    display: "flex",
    minWidth: 0,
    minHeight: 0,
  },
  variants: {
    placement: {
      top: {
        alignItems: "stretch",
        marginInline: "calc(-1 * var(--gap-md))",
        paddingInlineStart: "var(--gap-sm)",
        borderBottom: "1px solid var(--md-sys-color-outline-variant)",
      },
      side: {
        flexDirection: "column",
        // VOF: thin Telegram-style rail (desktop and phone)
        width: "80px",
        padding: "4px",
        margin: "0 var(--gap-md) var(--gap-md) 0",
        borderRadius: "var(--borderRadius-xl)",
        background: "var(--md-sys-color-surface-container-low)",
        _phone: {
          width: "60px",
          padding: "2px",
          margin: "0 2px 6px 0",
        },
      },
    },
  },
});

const List = styled("div", {
  base: {
    display: "flex",
    gap: "2px",
    flexGrow: 1,
    minWidth: 0,
    minHeight: 0,
    scrollbarWidth: "none",
    overscrollBehavior: "contain",
    "&::-webkit-scrollbar": { display: "none" },
  },
  variants: {
    placement: {
      top: {
        overflowX: "auto",
        overflowY: "hidden",
        paddingInlineEnd: "var(--gap-sm)",
      },
      side: {
        flexDirection: "column",
        overflowY: "auto",
        overflowX: "hidden",
      },
    },
  },
});

/**
 * Arrow at either end of the tabs (phones swipe instead)
 */
function PageArrow(props: {
  placement: "top" | "side";
  direction: -1 | 1;
  onClick: () => void;
}) {
  const label = () => (props.direction < 0 ? "Earlier tabs" : "More tabs");
  const path = () =>
    props.placement === "side"
      ? props.direction < 0
        ? "M5 15l7-7 7 7"
        : "M5 9l7 7 7-7"
      : props.direction < 0
        ? "M15 5l-7 7 7 7"
        : "M9 5l7 7-7 7";

  return (
    <PageButton
      type="button"
      placement={props.placement}
      title={label()}
      aria-label={label()}
      onClick={() => props.onClick()}
    >
      <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden>
        <path d={path()} fill="none" stroke="currentColor" stroke-width="2.5" />
      </svg>
    </PageButton>
  );
}

const PageButton = styled("button", {
  base: {
    flexShrink: 0,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    border: "none",
    background: "transparent",
    cursor: "pointer",
    color: "var(--md-sys-color-primary)",
    "&:hover": { background: "var(--md-sys-color-surface-container-high)" },
    _phone: { display: "none" },
  },
  variants: {
    placement: {
      top: { padding: "0 6px" },
      side: { padding: "4px 0", borderRadius: "var(--borderRadius-md)" },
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
    "&[data-on]": { color: "var(--md-sys-color-primary)" },
  },
  variants: {
    placement: {
      top: {
        padding: "8px 10px 8px 6px",
        borderRight: "1px solid var(--md-sys-color-outline-variant)",
        marginBlock: "6px",
      },
      side: {
        flexDirection: "column",
        gap: "2px",
        marginBottom: "4px",
        fontSize: "11px",
        textAlign: "center",
        borderBottom: "1px solid var(--md-sys-color-outline-variant)",
        padding: "8px 2px",
        "& > span": { display: "none" },
      },
    },
  },
});

const Tab = styled("button", {
  base: {
    position: "relative",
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
        padding: "7px 2px",
        gap: "3px",
        fontSize: "11px",
        lineHeight: 1.15,
        borderRadius: "var(--borderRadius-md)",
        "& .vof-tab-name": {
          display: "-webkit-box",
          WebkitLineClamp: 2,
          WebkitBoxOrient: "vertical",
          width: "100%",
        },
        _phone: {
          gap: "2px",
          padding: "6px 1px",
          fontSize: "10px",
        },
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

const Pinned = styled("div", {
  base: {
    position: "relative",
    flexShrink: 0,
    display: "flex",
    gap: "2px",
    borderRadius: "var(--borderRadius-lg)",
    background: "var(--md-sys-color-surface-container-high)",
  },
  variants: {
    placement: {
      top: { marginBlock: "4px", marginInlineEnd: "6px", paddingInline: "4px" },
      side: {
        flexDirection: "column",
        paddingBlock: "4px",
        marginBottom: "6px",
      },
    },
  },
});

/**
 * VOF: box around the staff rooms and tools
 */
const Staff = styled("div", {
  base: {
    flexShrink: 0,
    display: "flex",
    gap: "2px",
    borderRadius: "var(--borderRadius-lg)",
    border:
      "1px solid color-mix(in srgb, var(--md-sys-color-primary) 45%, transparent)",
    background:
      "color-mix(in srgb, var(--md-sys-color-primary) 8%, transparent)",
  },
  variants: {
    placement: {
      top: { marginBlock: "4px", marginInline: "4px 6px" },
      side: { flexDirection: "column", marginBlock: "4px 6px" },
    },
  },
});

const StaffLabel = styled("span", {
  base: {
    display: "flex",
    alignItems: "center",
    gap: "3px",
    fontWeight: 700,
    color: "var(--md-sys-color-primary)",
  },
});

const Chevron = styled("svg", {
  base: {
    flexShrink: 0,
    width: "14px",
    height: "14px",
    transition: "transform 0.15s",
    "&[data-open]": { transform: "rotate(180deg)" },
    "&[data-side]": { transform: "rotate(90deg)" },
    "&[data-side][data-open]": { transform: "rotate(-90deg)" },
  },
});

const PinMark = styled("span", {
  base: {
    position: "absolute",
    top: "4px",
    left: "5px",
    display: "flex",
    color: "var(--md-sys-color-on-surface-variant)",
    opacity: 0.7,
    pointerEvents: "none",
  },
});

const Name = styled("span", {
  base: {
    minWidth: 0,
    overflow: "hidden",
    textOverflow: "ellipsis",
    overflowWrap: "break-word",
    hyphens: "auto",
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
