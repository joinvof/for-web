import {
  Show,
  createEffect,
  createMemo,
  createSignal,
  on,
  onCleanup,
} from "solid-js";

import { Trans, useLingui } from "@lingui/solid/macro";
import type { Channel, Message } from "stoat.js";
import { styled } from "styled-system/jsx";

import { useClient } from "@revolt/client";
import { useNavigate, useSmartParams } from "@revolt/routing";
import {
  checkStages,
  inviteBot,
  isLive,
  showSince,
  stageChannels,
  useVoice,
} from "@revolt/rtc";
import { useState } from "@revolt/state";
import { Button } from "@revolt/ui";
import { Symbol } from "@revolt/ui/components/utils/Symbol";

import { allOpen, setAllOpen } from "./channels/text/allFeed";
import { useSlideTo } from "./navigation/places";

/** Prefix of the layout keys remembering shows whose bar this device closed */
const CLOSED_KEY = "VOF_STAGE_BAR_CLOSED:";

/** Everyone hears of a show at once, so ask the service spread over this time */
const SPREAD_MS = 4_000;

/** In case an update about who is in the room was missed */
const AGAIN_MS = 5 * 60_000;

/**
 * Go to the stage and join it. In a call the room only opens, since joining
 * would hang up; its button there says so.
 */
function useJoinStage() {
  const voice = useVoice();
  const navigate = useNavigate();
  const slideTo = useSlideTo();

  return (channel: Channel) => {
    if (!voice.room()) void voice.connect(channel);
    setAllOpen(false);
    navigate(channel.path);
    // on a phone the menu may be covering the page
    slideTo("page");
  };
}

/** Whether I'm in this room, here or on another device */
function useIsIn() {
  const client = useClient();
  const voice = useVoice();

  return (channel: Channel) =>
    voice.channel()?.id === channel.id ||
    channel.voiceParticipants.has(client().user!.id);
}

/**
 * VOF: "The Live Stage is on" across the top, in every room of the server.
 * The app already hears who is in a voice room, so nothing has to keep asking
 * whether a show is on.
 */
export function StageBar() {
  const { t } = useLingui();
  const state = useState();
  const client = useClient();
  const voice = useVoice();
  const params = useSmartParams();
  const join = useJoinStage();
  const isIn = useIsIn();

  const stages = createMemo(() =>
    stageChannels()
      .map((id) => client().channels.get(id))
      .filter((channel) => !!channel),
  );
  const busy = createMemo(() =>
    stages()
      .filter((channel) => channel.voiceParticipants.size)
      .map((channel) => channel.id)
      .join(),
  );

  // The service knows whether it's a show, and which one
  createEffect(
    on([client, busy], ([current, busy], before) => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const check = (wait: number) => {
        clearTimeout(timer);
        timer = setTimeout(() => {
          void checkStages(true);
          if (busy) check(AGAIN_MS * (0.8 + Math.random() * 0.4));
        }, wait);
      };
      const soon = () => check(Math.random() * SPREAD_MS);

      if (busy || before?.[1]) soon();
      // Back after losing the connection
      current.addListener("ready", soon);
      onCleanup(() => {
        clearTimeout(timer);
        current.removeListener("ready", soon);
      });
    }),
  );

  const key = (channel: Channel) => `${channel.id}:${showSince(channel.id)}`;

  createEffect(() => {
    const now = stages()
      .filter((channel) => showSince(channel.id))
      .map(key);
    // Forget closed bars of earlier shows, once another is on
    if (now.length)
      state.layout.forgetSections(CLOSED_KEY, (id) => now.includes(id));
  });

  const show = createMemo(() =>
    stages().find(
      (channel) =>
        channel.serverId === params().serverId &&
        (channel.id !== params().channelId || allOpen()) &&
        channel.voiceParticipants.size > 0 &&
        isLive(channel.id) &&
        !!showSince(channel.id) &&
        !isIn(channel) &&
        voice.removedStage() !== channel.id &&
        channel.havePermission("Connect") &&
        !state.layout.getSectionState(CLOSED_KEY + key(channel)),
    ),
  );

  return (
    <Show when={show()}>
      {(channel) => (
        <Bar role="region" aria-label={t`Live Stage`}>
          <Live>
            <Trans>LIVE</Trans>
          </Live>
          <Line>
            <Trans>Live Stage is on now</Trans>
          </Line>
          <Join type="button" onClick={() => join(channel())}>
            <Trans>Join</Trans>
          </Join>
          <Close
            type="button"
            aria-label={t`Hide until the next show`}
            onClick={() =>
              state.layout.setSectionState(CLOSED_KEY + key(channel()), true)
            }
          >
            <Symbol size={22}>close</Symbol>
          </Close>
        </Bar>
      )}
    </Show>
  );
}

/**
 * VOF: pop-up for someone staff invited to the show. The invite is a private
 * message from our bot, which stays in Messages if this is missed.
 */
export function StageInvite() {
  const { t } = useLingui();
  const client = useClient();
  const join = useJoinStage();
  const isIn = useIsIn();

  const [invite, setInvite] = createSignal<{ stage: string; words: string }>();

  createEffect(
    on(client, (current) => {
      const onMessage = (message: Message) => {
        if (
          !inviteBot() ||
          message.authorId !== inviteBot() ||
          message.channel?.type !== "DirectMessage"
        )
          return;
        const stage = stageChannels().find((id) =>
          message.content.includes(`/channel/${id}`),
        );
        if (!stage) return;
        void checkStages(true);
        setInvite({
          stage,
          words: message.content.split("\n")[0].replaceAll("**", ""),
        });
      };
      setInvite();
      current.addListener("messageCreate", onMessage);
      onCleanup(() => current.removeListener("messageCreate", onMessage));
    }),
  );

  const channel = createMemo(() => {
    const stage = invite() && client().channels.get(invite()!.stage);
    return stage && isLive(stage.id) && !isIn(stage) ? stage : undefined;
  });

  return (
    <Place role="region" aria-live="polite" aria-label={t`Live Stage invite`}>
      <Show when={channel()}>
        {(channel) => (
          <Card>
            <Live>
              <Trans>LIVE</Trans>
            </Live>
            <span>{invite()?.words}</span>
            <Small>
              <Trans>
                You come in as a listener. Nobody can hear or see you.
              </Trans>
            </Small>
            <Buttons>
              <Button variant="tonal" onPress={() => setInvite()}>
                <Trans>Not now</Trans>
              </Button>
              <Button
                onPress={() => {
                  const stage = channel();
                  setInvite();
                  join(stage);
                }}
              >
                <Trans>Join</Trans>
              </Button>
            </Buttons>
          </Card>
        )}
      </Show>
    </Place>
  );
}

const Bar = styled("div", {
  base: {
    flexShrink: 0,
    minHeight: "48px",
    // the app is two screens wide while the phone menu is open
    width: "100%",
    maxWidth: "100vw",
    paddingInline: "var(--gap-lg) var(--gap-sm)",

    display: "flex",
    gap: "var(--gap-md)",
    alignItems: "center",
    justifyContent: "center",

    fontSize: "15px",
    fontWeight: 600,
    color: "var(--md-sys-color-on-surface)",
    background: "var(--md-sys-color-surface-container-highest)",
    borderBottom: "2px solid var(--md-sys-color-primary)",
  },
});

const Live = styled("span", {
  base: {
    flexShrink: 0,
    alignSelf: "center",
    padding: "2px 8px",
    borderRadius: "var(--borderRadius-sm)",
    fontSize: "12px",
    fontWeight: 700,
    letterSpacing: "0.06em",
    color: "#fff",
    background: "#c62828",
  },
});

const Line = styled("span", {
  base: {
    minWidth: 0,
    _phone: { flexGrow: 1 },
  },
});

const Join = styled("button", {
  base: {
    flexShrink: 0,
    minHeight: "36px",
    paddingInline: "18px",
    borderRadius: "var(--borderRadius-full)",
    cursor: "pointer",
    fontWeight: 600,
    color: "var(--md-sys-color-on-primary)",
    background: "var(--md-sys-color-primary)",

    _focusVisible: {
      outline: "2px solid var(--md-sys-color-on-surface)",
      outlineOffset: "2px",
    },
  },
});

const Close = styled("button", {
  base: {
    flexShrink: 0,
    width: "44px",
    height: "44px",
    display: "grid",
    placeItems: "center",
    cursor: "pointer",
    borderRadius: "var(--borderRadius-full)",

    _focusVisible: {
      outline: "2px solid var(--md-sys-color-on-surface)",
      outlineOffset: "-4px",
    },
  },
});

/** Where friend requests show too, and on top of them: a show doesn't wait */
const Place = styled("div", {
  base: {
    position: "fixed",
    zIndex: 96,
    top: "calc(var(--inset-top) + 64px)",
    right: "calc(var(--inset-right) + 16px)",
    width: "340px",
    pointerEvents: "none",

    _phone: {
      left: "calc(var(--inset-left) + 12px)",
      right: "calc(var(--inset-right) + 12px)",
      width: "auto",
    },

    // the welcome tour points at buttons this could cover
    "body:has([data-vof-tour]) &": { display: "none" },
  },
});

const Card = styled("div", {
  base: {
    display: "flex",
    flexDirection: "column",
    gap: "var(--gap-md)",
    padding: "var(--gap-lg)",
    pointerEvents: "auto",
    overflowWrap: "anywhere",
    borderRadius: "var(--borderRadius-lg)",
    border: "2px solid var(--md-sys-color-primary)",
    color: "var(--md-sys-color-on-surface)",
    background: "var(--md-sys-color-surface-container)",
    boxShadow: "0 8px 28px rgba(0, 0, 0, 0.45)",

    "& > :first-child": { alignSelf: "flex-start" },
  },
});

const Small = styled("span", {
  base: { fontSize: "13px", opacity: 0.8 },
});

const Buttons = styled("div", {
  base: {
    display: "grid",
    gridTemplateColumns: "1fr 1fr",
    gap: "var(--gap-md)",
  },
});
