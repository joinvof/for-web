import {
  Match,
  Show,
  Switch,
  createEffect,
  createSignal,
  on,
  onCleanup,
} from "solid-js";
import { Portal } from "solid-js/web";

import { Trans } from "@lingui/solid/macro";
import { css, cva } from "styled-system/css";
import { styled } from "styled-system/jsx";
import { decodeTime, ulid } from "ulid";

import { DraftMessages, Messages } from "@revolt/app";
import { useClient } from "@revolt/client";
import { useDevice } from "@revolt/common";
import { markHeartSeen, unseenHearts } from "@revolt/common/lib/hearts";
import { isHelpDesk } from "@revolt/common/lib/help";
import {
  isPrayerRoom,
  onlyWallNews,
  prayerOverview,
  prayerTab,
  setPrayerTab,
} from "@revolt/common/lib/prayer";
import {
  addUnseenMentions,
  markMentionSeen,
  unseenMentions,
} from "@revolt/common/lib/unseenMentions";
import { Keybind, KeybindAction, createKeybind } from "@revolt/keybinds";
import { useLocation, useNavigate, useSmartParams } from "@revolt/routing";
import { useVoice } from "@revolt/rtc";
import { useState } from "@revolt/state";
import { LAYOUT_SECTIONS } from "@revolt/state/stores/Layout";
import {
  BelowFloatingHeader,
  Header,
  NewMessages,
  Symbol,
  Text,
  main,
} from "@revolt/ui";
import { VoiceChannelCallCardMount } from "@revolt/ui/components/features/voice/callCard/VoiceCallCard";

import { HeaderIcon } from "../../common/CommonHeader";
import { HelpDesk } from "../../help/HelpDesk";
import { PrayerTabs, PrayerWall } from "../../prayer/PrayerWall";
import { ChannelHeader } from "../ChannelHeader";
import { ChannelPageProps } from "../ChannelPage";

import { Channel } from "stoat.js";
import { AllFeed, allOpen, setAllOpen } from "./allFeed";
import { ChannelTabs } from "./ChannelTabs";
import { MessageComposition } from "./Composition";
import { isLargeServer } from "./largeServer";
import { MemberSidebar } from "./MemberSidebar";
import { TextSearchSidebar } from "./TextSearchSidebar";
import { VideoRoom } from "./VideoRoom";
import { ChannelWatermark } from "./Watermark";

/**
 * State of the channel sidebar
 */
export type SidebarState =
  | {
      state: "search";
      query: string;
    }
  | {
      state: "pins";
    }
  | {
      state: "default";
    };

export function canIHasSidebar(ch: Channel) {
  return !["SavedMessages", "DirectMessage"].includes(ch.type);
}

/**
 * Channel component
 */
export function TextChannel(props: ChannelPageProps) {
  const state = useState();
  const client = useClient();
  const { layout } = useDevice();

  // Sidebar state
  const [sidebarState, setSidebarState] = createSignal<SidebarState>({
    state: "default",
  });

  const sidebarShown = () =>
    (state.layout.getSectionState(LAYOUT_SECTIONS.MEMBER_SIDEBAR, true) &&
      canIHasSidebar(props.channel)) ||
    sidebarState().state !== "default";

  /** Close members, pins and search */
  function closeSidebar() {
    setSidebarState({ state: "default" });
    state.layout.setSectionState(LAYOUT_SECTIONS.MEMBER_SIDEBAR, false, true);
  }

  // Last unread message id
  const [lastId, setLastId] = createSignal<string>();

  // Read highlighted message id from parameters
  const params = useSmartParams();
  const navigate = useNavigate();

  /**
   * Message id to be highlighted
   * @returns Message Id
   */
  const highlightMessageId = () => params().messageId;

  const canConnect = () =>
    props.channel.isVoice && props.channel.havePermission("Connect");

  // Get a reference to the message box's load latest function
  let jumpToBottomRef: ((nearby?: string) => void) | undefined;

  const [atEnd, setEnd] = createSignal(true);

  // Store last unread message id
  createEffect(
    on(
      () => props.channel.id,
      (id) =>
        setLastId(
          props.channel.unread
            ? (client().channelUnreads.get(id)?.lastMessageId as string)
            : undefined,
        ),
    ),
  );

  // VOF: the All tab is only for servers
  const allActive = () => allOpen() && !!props.channel.server;

  // VOF: the Prayer Requests room opens on its wall, unless the member came for
  // a message. A link to a request (?prayer=12) always opens the wall.
  const location = useLocation();
  const wallShown = () =>
    isPrayerRoom(props.channel.id) && prayerTab() === "wall" && !allActive();
  createEffect(
    on(
      () => [props.channel.id, params().messageId, location.query.prayer],
      ([, messageId, prayer], before) => {
        if (prayer) setAllOpen(false);
        if (prayer || !before || before[0] !== props.channel.id)
          setPrayerTab(messageId && !prayer ? "chat" : "wall");
        else if (messageId) setPrayerTab("chat");
      },
    ),
  );

  // VOF: the bot's lines about new requests are no news to someone on the wall.
  // If members wrote something too, the Chat tab gets a dot instead.
  const [chatNews, setChatNews] = createSignal(false);
  createEffect(
    on(
      () => wallShown() && props.channel.unread && props.channel.lastMessageId,
      async (newest) => {
        setChatNews(false);
        if (!newest) return;
        const { channel } = props;
        const after = client().channelUnreads.get(channel.id)?.lastMessageId;
        let seen = false;
        if (after && !channel.mentions?.size) {
          const unread = await channel
            .fetchMessages({ after, sort: "Oldest", limit: 100 })
            .catch(() => []);
          seen =
            unread.length < 100 &&
            onlyWallNews(
              unread.map((message) => message.authorId),
              prayerOverview()?.bot,
            );
        }
        // something else may have come in, or they moved on
        if (!wallShown() || channel.lastMessageId !== newest) return;
        if (seen && document.hasFocus()) void channel.ack();
        else setChatNews(!seen);
      },
    ),
  );

  // VOF: next to an enlarged Live Stage video, the messages move there
  const voice = useVoice();
  const onStagePage = () =>
    !!voice.stage() && voice.channel()?.id === props.channel.id;
  const stageChat = () => (onStagePage() ? voice.stageChat() : undefined);
  // Behind the video nobody reads them, so they stay unread
  // (nor behind the All tab, where an @ would be gone before anyone saw it)
  const chatCovered = () =>
    allActive() ||
    wallShown() ||
    (onStagePage() && voice.enlarged && !stageChat()) ||
    (layout() === "phone" && sidebarShown());

  // VOF: the Help Desk shows tickets instead, and seeing those is enough
  const seenAll = () => atEnd() || isHelpDesk(props.channel.id);

  // VOF: remember who tagged or answered the member before the room is marked
  // as read below. In private messages everything is for them anyway.
  createEffect(() => {
    const { id, type, mentions } = props.channel;
    addUnseenMentions(id, type === "DirectMessage" ? [] : (mentions ?? []));
  });

  function goTo(id: string) {
    const there = () => navigate(`${props.channel.path}/${id}`);
    if (highlightMessageId() !== id) return there();
    // been there before: leave first, or nothing would move
    navigate(props.channel.path);
    setTimeout(there);
  }

  /** Go to the oldest message for the member that they haven't seen */
  function jumpToMention() {
    const id = unseenMentions(props.channel.id)[0];
    if (!id) return;
    // also when it can't be found, such as after it was deleted
    markMentionSeen(props.channel.id, id);
    goTo(id);
  }

  /** Go to the member's oldest post with reactions they haven't seen */
  function jumpToHeart() {
    const id = unseenHearts(props.channel.id)[0];
    if (!id) return;
    markHeartSeen(id);
    goTo(id);
  }

  // Mark channel as read whenever it is marked as unread
  createEffect(
    on(
      // must be at the end of the conversation
      () => props.channel.unread && seenAll() && !chatCovered(),
      (unread) => {
        if (unread) {
          if (document.hasFocus()) {
            // acknowledge the message
            props.channel.ack();
          } else {
            // otherwise mark this location as the last read location
            if (!lastId()) {
              // (taking away one second from the seed)
              setLastId(ulid(decodeTime(props.channel.lastMessageId!) - 1));
            }
          }
        }
      },
    ),
  );

  // Mark as read on re-focus
  function onFocus() {
    if (props.channel.unread && seenAll() && !chatCovered()) {
      props.channel.ack();
    }
  }

  function onVisibilityChange() {
    if (document.visibilityState === "visible") onFocus();
  }

  // Chromium + webkit
  window.addEventListener("focus", onFocus);
  // Gecko
  document.addEventListener("focus", onFocus);
  // Mobile (eg. unlock screen)
  document.addEventListener("visibilitychange", onVisibilityChange);
  onCleanup(() => {
    // Mobile
    document.removeEventListener("visibilitychange", onVisibilityChange);
    // Gecko
    document.removeEventListener("focus", onFocus);
    // Chromium + webkit
    window.removeEventListener("focus", onFocus);
  });

  // Register ack/jump latest
  createKeybind(KeybindAction.CHAT_JUMP_END, () => {
    // Mark channel as read if not already
    if (props.channel.unread) {
      props.channel.ack();
    }

    // Clear the last unread id
    if (lastId()) {
      setLastId(undefined);
    }

    // Scroll to the bottom
    jumpToBottomRef?.();
  });

  // Sidebar scroll target
  let sidebarScrollTargetElement!: HTMLDivElement;

  // todo: in the future maybe persist per ID?
  createEffect(
    on(
      () => props.channel.id,
      () => setSidebarState({ state: "default" }),
    ),
  );

  // VOF: on phones the sidebar covers the chat, so get it out of the way when
  // the member picks another room or a message from the pins or search
  createEffect(
    on([() => props.channel.id, highlightMessageId], () => {
      if (layout() === "phone") closeSidebar();
    }),
  );

  // If this is a server text channel, sync the members
  // todo: useQuery
  createEffect(
    on(
      () => props.channel.serverId,
      (serverId, prevServerId) =>
        // This effect tracks channel, not serverId, therefore we must ensure the old serverId
        // is not the same as the current serverId
        prevServerId !== serverId &&
        props.channel.type === "TextChannel" &&
        props.channel.server?.syncMembers(isLargeServer(props.channel.server)),
    ),
  );

  // VOF: picking any channel closes the All tab
  if (params().messageId) setAllOpen(false);
  createEffect(
    on(
      () => props.channel.id,
      () => setAllOpen(false),
      { defer: true },
    ),
  );

  const Chat = () => (
    <>
      <Messages
        channel={props.channel}
        lastReadId={lastId}
        onNothingNew={() => setLastId(undefined)}
        pendingMessages={(pendingProps) => (
          <DraftMessages
            channel={props.channel}
            tail={pendingProps.tail}
            sentIds={pendingProps.ids}
          />
        )}
        highlightedMessageId={highlightMessageId}
        clearHighlightedMessage={() => navigate(".")}
        jumpToBottomRef={(ref) => (jumpToBottomRef = ref)}
        atEnd={[atEnd, setEnd]}
        mentions={unseenMentions(props.channel.id)}
        onJumpToMention={jumpToMention}
        hearts={unseenHearts(props.channel.id)}
        onJumpToHeart={jumpToHeart}
      />

      <MessageComposition
        channel={props.channel}
        onMessageSend={() => jumpToBottomRef?.()}
      />
    </>
  );

  return (
    <>
      <Header placement="primary">
        <Show
          when={!allActive()}
          fallback={
            <>
              <HeaderIcon>
                <span />
              </HeaderIcon>
              <AllTitle>All messages</AllTitle>
            </>
          }
        >
          <ChannelHeader
            channel={props.channel}
            sidebarState={sidebarState}
            setSidebarState={setSidebarState}
          />
        </Show>
      </Header>
      <Content>
        <ChannelTabs channel={props.channel} placement="side" />
        <main class={main()}>
          <ChannelTabs channel={props.channel} placement="top" />
          <Show
            when={!allActive()}
            fallback={<AllFeed server={props.channel.server!} />}
          >
            <VideoRoom channel={props.channel} />
            <Show when={isPrayerRoom(props.channel.id)}>
              <PrayerTabs
                tab={prayerTab()}
                unread={chatNews()}
                onPick={setPrayerTab}
              />
            </Show>
            <Show
              when={canConnect()}
              fallback={
                <Show when={!wallShown()}>
                  <BelowFloatingHeader>
                    <div>
                      <NewMessages
                        lastId={lastId}
                        jumpBack={() => navigate(lastId()!)}
                        dismiss={() => setLastId()}
                      />
                    </div>
                  </BelowFloatingHeader>
                </Show>
              }
            >
              <VoiceChannelCallCardMount channel={props.channel} />
            </Show>

            <Show
              when={stageChat()}
              fallback={
                <Switch fallback={<Chat />}>
                  <Match when={isHelpDesk(props.channel.id)}>
                    <HelpDesk channel={props.channel} />
                  </Match>
                  <Match when={wallShown()}>
                    <PrayerWall channel={props.channel} />
                  </Match>
                </Switch>
              }
            >
              {(slot) => (
                <Portal
                  mount={slot()}
                  ref={(el) => (el.className = stageChatStyles)}
                >
                  <Chat />
                  <ChannelWatermark channel={props.channel} />
                </Portal>
              )}
            </Show>
          </Show>
        </main>
        <Show when={sidebarShown()}>
          <div
            ref={sidebarScrollTargetElement}
            use:scrollable={{
              direction: "y",
              showOnHover: true,
              class: sidebar(),
            }}
            style={{
              width:
                layout() !== "phone" && sidebarState().state !== "default"
                  ? "360px"
                  : "",
            }}
          >
            <Show when={layout() === "phone"}>
              <BackToChat type="button" onClick={closeSidebar}>
                <Symbol>arrow_back</Symbol>
                <Trans>Back to chat</Trans>
              </BackToChat>
            </Show>
            <Switch
              fallback={
                <MemberSidebar
                  channel={props.channel}
                  scrollTargetElement={sidebarScrollTargetElement}
                  isLargeServer={isLargeServer(props.channel.server)}
                />
              }
            >
              <Match when={sidebarState().state === "search"}>
                <WideSidebarContainer>
                  <SidebarTitle>
                    <Text class="label" size="large">
                      Search Results
                    </Text>
                  </SidebarTitle>
                  <TextSearchSidebar
                    channel={props.channel}
                    query={{
                      query: (sidebarState() as { query: string }).query,
                    }}
                  />
                </WideSidebarContainer>
              </Match>
              <Match when={sidebarState().state === "pins"}>
                <WideSidebarContainer>
                  <SidebarTitle>
                    <Text class="label" size="large">
                      Pinned Messages
                    </Text>
                  </SidebarTitle>
                  <TextSearchSidebar
                    channel={props.channel}
                    query={{ pinned: true, sort: "Latest" }}
                  />
                </WideSidebarContainer>
              </Match>
            </Switch>

            <Show when={sidebarState().state !== "default"}>
              <Keybind
                keybind={KeybindAction.CLOSE_SIDEBAR}
                onPressed={() => setSidebarState({ state: "default" })}
              />
            </Show>
          </div>
        </Show>
        <ChannelWatermark channel={props.channel} />
      </Content>
    </>
  );
}

/**
 * Main content row layout
 */
const AllTitle = styled("div", {
  base: {
    paddingInline: "var(--gap-md)",
    fontSize: "16px",
    fontWeight: 600,
  },
});

const Content = styled("div", {
  base: {
    display: "flex",
    flexDirection: "row",
    flexGrow: 1,
    minWidth: 0,
    minHeight: 0,
    // VOF: keeps the watermark overlay inside this area, under popups
    position: "relative",
    isolation: "isolate",
  },
});

/** The messages and message box inside the Live Stage panel */
const stageChatStyles = css({
  flexGrow: 1,
  minHeight: 0,
  display: "flex",
  flexDirection: "column",
  position: "relative",
  isolation: "isolate",
  paddingInline: "var(--gap-md)",
});

/**
 * Base styles
 */
const sidebar = cva({
  base: {
    flexShrink: 0,
    width: "var(--layout-width-channel-sidebar)",
    // margin: "var(--gap-md)",
    borderRadius: "var(--borderRadius-lg)",
    // color: "var(--colours-sidebar-channels-foreground)",
    // background: "var(--colours-sidebar-channels-background)",

    // VOF: no room beside the chat on phones, so cover it. Same level as the
    // new messages bar and the watermark, which come before and after it.
    _phone: {
      position: "absolute",
      inset: 0,
      zIndex: 10,
      width: "100%",
      borderRadius: 0,
      background: "var(--md-sys-color-surface-container-low)",
      overscrollBehavior: "contain",
    },
  },
});

/**
 * Container styles
 */
const WideSidebarContainer = styled("div", {
  base: {
    paddingRight: "var(--gap-md)",
    width: "360px",

    _phone: { width: "100%", paddingInline: "var(--gap-md)" },
  },
});

/**
 * Closes the sidebar on phones, stays in view while scrolling
 */
const BackToChat = styled("button", {
  base: {
    position: "sticky",
    top: 0,
    zIndex: 1,
    width: "100%",
    minHeight: "48px",
    paddingInline: "14px",
    display: "flex",
    alignItems: "center",
    gap: "var(--gap-md)",
    fontWeight: 600,
    cursor: "pointer",
    color: "var(--md-sys-color-primary)",
    background: "var(--md-sys-color-surface-container-low)",
    borderBottom: "1px solid var(--md-sys-color-outline-variant)",
  },
});

/**
 * Sidebar title
 */
const SidebarTitle = styled("div", {
  base: {
    padding: "var(--gap-md)",
    color: "var(--md-sys-color-on-surface)",
  },
});
