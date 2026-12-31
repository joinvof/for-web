import {
  For,
  JSX,
  Match,
  Show,
  Switch,
  createEffect,
  createMemo,
  onCleanup,
  untrack,
} from "solid-js";

import { Trans, useLingui } from "@lingui/solid/macro";
import type { Participant } from "livekit-client";
import { styled } from "styled-system/jsx";

import { useUser } from "@revolt/markdown/users";
import {
  type StageAction,
  type StagePeople,
  isStageStaff,
  isStarter,
  onStage,
  participantName,
  useVoice,
} from "@revolt/rtc";
import {
  Avatar,
  Button,
  IconButton,
  typography,
} from "@revolt/ui/components/design";
import { OverflowingText } from "@revolt/ui/components/utils";
import { Symbol } from "@revolt/ui/components/utils/Symbol";
import { scrollableStyles } from "@revolt/ui/directives";

/** How many quiet listeners to list. Hands are always all shown. */
const LISTENERS_SHOWN = 50;

/**
 * Raise or lower my hand
 */
export function HandButton(props: { size: "xs" | "sm" }) {
  const voice = useVoice();
  const { t } = useLingui();
  const up = () => !!voice.stage()?.me.attributes.hand;
  const label = () => (up() ? t`Lower hand` : t`Raise hand`);

  return (
    <Button
      size={props.size}
      variant={up() ? "filled" : "tonal"}
      aria-label={label()}
      onPress={() => voice.toggleHand()}
    >
      <Symbol>back_hand</Symbol>
      <Show when={props.size !== "xs"}>
        <Label>{label()}</Label>
      </Show>
    </Button>
  );
}

/**
 * Someone who was brought up can step down
 */
export function LeaveStageButton(props: { size: "xs" | "sm" }) {
  const voice = useVoice();
  const { t } = useLingui();
  const me = () => voice.stage()!.me;

  return (
    <Show when={onStage(me()) && !isStageStaff(me())}>
      <IconButton
        size={props.size}
        variant="tonal"
        aria-label={t`Leave the stage`}
        onPress={() => voice.stageAction("down", me().identity)}
        use:floating={{
          tooltip: { placement: "top", content: t`Leave the stage` },
        }}
      >
        <Symbol>arrow_downward</Symbol>
      </IconButton>
    </Show>
  );
}

/**
 * One line that says where I am and what I can do
 */
export function StageStatus() {
  const voice = useVoice();
  const people = () => voice.stage()!;
  /** Someone who can end the show is here */
  const hosted = () =>
    [...people().onStage, ...people().hands, ...people().listening].some(
      isStarter,
    );

  return (
    <StatusLine>
      <span role="status">
        <Switch
          fallback={<Trans>You're listening. Raise your hand to talk.</Trans>}
        >
          <Match when={!hosted()}>
            <Trans>
              The host dropped off. The show ends in a few minutes unless they
              come back.
            </Trans>
          </Match>
          <Match when={onStage(people().me) && voice.microphone()}>
            <Trans>You're on stage and everyone can hear you.</Trans>
          </Match>
          <Match when={onStage(people().me)}>
            <Trans>You're on stage. Tap the microphone to talk.</Trans>
          </Match>
          <Match when={people().me.attributes.hand}>
            <Trans>Your hand is up. Staff can see it.</Trans>
          </Match>
        </Switch>
      </span>
      <Show when={!voice.stagePanel()}>
        <PanelButtons />
      </Show>
      <Show when={isStarter(people().me)}>
        <Button
          size="xs"
          variant="_error"
          onPress={() => voice.askToEndStage()}
        >
          <Trans>End show</Trans>
        </Button>
      </Show>
    </StatusLine>
  );
}

const everyone = (people: StagePeople) =>
  people.onStage.length + people.hands.length + people.listening.length;

/**
 * Open the people, or the chat when the window covers it
 */
function PanelButtons() {
  const voice = useVoice();
  const { t } = useLingui();
  const people = () => voice.stage()!;

  return (
    <Buttons>
      <Badged>
        <Button
          size="xs"
          variant="filled"
          aria-label={t`See who is here`}
          onPress={() => voice.openStagePanel("people")}
        >
          <Symbol>groups</Symbol>
          <Label>
            <Trans>People ({everyone(people())})</Trans>
          </Label>
        </Button>
        <HandCount />
      </Badged>
      <Show when={voice.enlarged}>
        <Badged>
          <Button
            size="xs"
            variant="filled"
            onPress={() => voice.openStagePanel("chat")}
          >
            <Symbol>chat</Symbol>
            <Label>
              <Trans>Chat</Trans>
            </Label>
          </Button>
          <UnreadDot />
        </Badged>
      </Show>
    </Buttons>
  );
}

/** Raised hands, for the staff who act on them */
function HandCount() {
  const voice = useVoice();
  const { t } = useLingui();
  const hands = () => voice.stage()?.hands.length ?? 0;

  return (
    <Show when={hands() && isStageStaff(voice.stage()!.me)}>
      <Bubble aria-label={t`Hands up (${hands()})`}>{hands()}</Bubble>
    </Show>
  );
}

function UnreadDot() {
  const voice = useVoice();
  const { t } = useLingui();

  return (
    <Show when={voice.stagePanel() !== "chat" && voice.channel()?.unread}>
      <Bubble dot role="img" aria-label={t`New messages`} />
    </Show>
  );
}

/**
 * The people and the chat, next to the video or below it on a phone
 */
export function StagePanel() {
  const voice = useVoice();
  const { t } = useLingui();
  const view = () => voice.stagePanel();

  return (
    <PanelBase>
      <PanelHeader>
        <Badged>
          <Button
            size="xs"
            variant={view() === "people" ? "filled" : "text"}
            aria-pressed={view() === "people"}
            onPress={() => voice.openStagePanel("people")}
          >
            <Trans>People ({everyone(voice.stage()!)})</Trans>
          </Button>
          <HandCount />
        </Badged>
        <Badged>
          <Button
            size="xs"
            variant={view() === "chat" ? "filled" : "text"}
            aria-pressed={view() === "chat"}
            onPress={() => voice.openStagePanel("chat")}
          >
            <Trans>Chat</Trans>
          </Button>
          <UnreadDot />
        </Badged>
        <Spacer />
        <IconButton
          size="xs"
          variant="standard"
          aria-label={t`Close`}
          onPress={() => voice.closeStagePanel()}
        >
          <Symbol>close</Symbol>
        </IconButton>
      </PanelHeader>
      <Show when={view() === "chat"} fallback={<StagePeopleList />}>
        <ChatSlot />
      </Show>
    </PanelBase>
  );
}

/**
 * The room's own messages. The channel page puts them here, so there is only
 * ever one copy of them and of the message box.
 */
function ChatSlot() {
  const voice = useVoice();
  onCleanup(() => voice.setStageChat());
  return <Slot ref={(el) => voice.setStageChat(el)} />;
}

/**
 * Shown while nobody is on stage
 */
export function EmptyStage() {
  return (
    <Empty>
      <Trans>Nobody is on stage yet.</Trans>
    </Empty>
  );
}

/**
 * Who has a hand up, who is on stage and who is listening
 */
function StagePeopleList() {
  const voice = useVoice();
  const { t } = useLingui();
  const people = () => voice.stage();
  const staff = createMemo(() => !!people() && isStageStaff(people()!.me));

  // Other staff remove people too
  createEffect(() => {
    if (!staff()) return;
    const check = () => void voice.checkStageRemoved();
    untrack(check);
    const timer = setInterval(check, 15_000);
    onCleanup(() => clearInterval(timer));
  });

  return (
    <List class={scrollableStyles()}>
      <Show when={people()}>
        <Section title={t`Hands up (${people()!.hands.length})`}>
          <For
            each={people()!.hands}
            fallback={
              <Note>
                <Trans>No hands up right now.</Trans>
              </Note>
            }
          >
            {(person) => (
              <PersonRow person={person}>
                <Action person={person} action="lower" text={t`Lower`} />
                <Action
                  person={person}
                  action="up"
                  text={t`Bring up`}
                  primary
                />
                <RemoveButton person={person} />
              </PersonRow>
            )}
          </For>
        </Section>
        <Section title={t`On stage (${people()!.onStage.length})`}>
          <For each={people()!.onStage}>
            {(person) => (
              <PersonRow person={person}>
                {/* read through people(), so it follows their microphone */}
                <Show when={people() && person.isMicrophoneEnabled}>
                  <Action person={person} action="mute" text={t`Mute`} />
                </Show>
                <Action person={person} action="down" text={t`Move down`} />
                <RemoveButton person={person} />
              </PersonRow>
            )}
          </For>
        </Section>
        <Section title={t`Listening (${people()!.listening.length})`}>
          <For each={people()!.listening.slice(0, LISTENERS_SHOWN)}>
            {(person) => (
              <PersonRow person={person} plain>
                <Action person={person} action="up" text={t`Bring up`} />
                <RemoveButton person={person} />
              </PersonRow>
            )}
          </For>
          <Show when={people()!.listening.length > LISTENERS_SHOWN}>
            <Note>
              <Trans>
                and {people()!.listening.length - LISTENERS_SHOWN} more. They
                show up at the top when they raise a hand.
              </Trans>
            </Note>
          </Show>
        </Section>
        <Show when={voice.stageRemoved().length}>
          <Section title={t`Removed (${voice.stageRemoved().length})`}>
            <For each={voice.stageRemoved()}>
              {(person) => (
                <Person>
                  <Avatar size={24} fallback={person.name} />
                  <Name>{person.name}</Name>
                  <Spacer />
                  <Button
                    size="xs"
                    variant="tonal"
                    onPress={() => voice.stageAction("back", person.id)}
                  >
                    <Trans>Let back in</Trans>
                  </Button>
                </Person>
              )}
            </For>
          </Section>
        </Show>
      </Show>
    </List>
  );
}

function Section(props: { title: string; children: JSX.Element }) {
  return (
    <section>
      <Heading>{props.title}</Heading>
      {props.children}
    </section>
  );
}

function PersonRow(props: {
  person: Participant;
  /** Don't load the account: there can be a lot of listeners */
  plain?: boolean;
  /** What staff can do */
  children: JSX.Element;
}) {
  const voice = useVoice();

  return (
    <Person>
      <Show
        when={!props.plain}
        fallback={
          <>
            <Avatar size={24} fallback={participantName(props.person)} />
            <Name>{participantName(props.person)}</Name>
          </>
        }
      >
        <Account person={props.person} />
      </Show>
      <Show when={isStageStaff(props.person)}>
        <StaffMark>
          <Trans>Staff</Trans>
        </StaffMark>
      </Show>
      <Spacer />
      <Show when={isStageStaff(voice.stage()!.me)}>{props.children}</Show>
    </Person>
  );
}

function Account(props: { person: Participant }) {
  const user = useUser(() => props.person.identity);
  const name = () =>
    user().user ? user().username : participantName(props.person);

  return (
    <>
      <Avatar size={24} src={user().avatar} fallback={name()} />
      <Name>{name()}</Name>
    </>
  );
}

function Action(props: {
  person: Participant;
  action: StageAction;
  text: string;
  primary?: boolean;
}) {
  const voice = useVoice();

  return (
    <Button
      size="xs"
      variant={props.primary ? "filled" : "tonal"}
      onPress={() => voice.stageAction(props.action, props.person.identity)}
    >
      {props.text}
    </Button>
  );
}

/**
 * Take someone out of the show. Not admins or MarkZ, who run it.
 */
function RemoveButton(props: { person: Participant }) {
  const voice = useVoice();
  const { t } = useLingui();

  return (
    <Show
      when={
        !isStarter(props.person) &&
        props.person.identity !== voice.stage()?.me.identity
      }
    >
      <IconButton
        size="xs"
        variant="standard"
        aria-label={t`Remove from the show`}
        onPress={() =>
          voice.askToRemove(
            props.person.identity,
            participantName(props.person),
          )
        }
        use:floating={{
          tooltip: { placement: "top", content: t`Remove from the show` },
        }}
      >
        <Symbol>person_remove</Symbol>
      </IconButton>
    </Show>
  );
}

function Name(props: { children: JSX.Element }) {
  return (
    <NameBase>
      <OverflowingText>{props.children}</OverflowingText>
    </NameBase>
  );
}

const Label = styled("span", {
  base: { marginInlineStart: "var(--gap-md)" },
});

const Badged = styled("div", {
  base: { position: "relative" },
});

const Bubble = styled("span", {
  base: {
    position: "absolute",
    top: "-6px",
    insetInlineEnd: "-6px",
    minWidth: "18px",
    paddingInline: "4px",
    borderRadius: "var(--borderRadius-full)",
    textAlign: "center",
    fontSize: "12px",
    lineHeight: "18px",
    fontWeight: 600,
    pointerEvents: "none",
    color: "var(--md-sys-color-on-error)",
    background: "var(--md-sys-color-error)",
  },
  variants: {
    dot: {
      true: {
        top: "-2px",
        insetInlineEnd: "-2px",
        minWidth: 0,
        width: "10px",
        height: "10px",
        paddingInline: 0,
      },
    },
  },
});

const StatusLine = styled("div", {
  base: {
    ...typography.raw({ class: "body" }),
    flexShrink: 0,
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "center",
    gap: "var(--gap-sm) var(--gap-lg)",
    textAlign: "center",
    color: "var(--md-sys-color-on-secondary-container)",

    // While typing on a phone, the video needs what space is left
    "@media (max-width: 600px) and (max-height: 500px)": { display: "none" },
  },
});

const Buttons = styled("div", {
  base: { display: "flex", gap: "var(--gap-md)" },
});

const Empty = styled("div", {
  base: {
    ...typography.raw({ class: "body" }),
    alignSelf: "center",
    color: "var(--md-sys-color-on-secondary-container)",
  },
});

const PanelBase = styled("aside", {
  base: {
    flexShrink: 0,
    width: "min(360px, 45%)",
    minHeight: 0,
    display: "flex",
    flexDirection: "column",
    overflow: "hidden",
    borderRadius: "var(--borderRadius-lg)",
    userSelect: "text",
    color: "var(--md-sys-color-on-surface)",
    background: "var(--md-sys-color-surface-container-lowest)",

    _phone: {
      width: "100%",
      height: "58%",
    },
  },
});

const PanelHeader = styled("div", {
  base: {
    flexShrink: 0,
    display: "flex",
    alignItems: "center",
    gap: "var(--gap-md)",
    padding: "var(--gap-md)",
  },
});

const Spacer = styled("div", {
  base: { flexGrow: 1 },
});

const Slot = styled("div", {
  base: {
    flexGrow: 1,
    minHeight: 0,
    display: "flex",
    flexDirection: "column",
  },
});

const List = styled("div", {
  base: {
    flexGrow: 1,
    minHeight: 0,
    paddingInline: "var(--gap-lg)",
    // The card is dragged by touch when it floats, so allow scrolling here
    touchAction: "pan-y",
  },
});

const Heading = styled("h3", {
  base: {
    ...typography.raw({ class: "label" }),
    paddingBlock: "var(--gap-md)",
  },
});

const Note = styled("p", {
  base: {
    ...typography.raw({ class: "body" }),
    paddingBlock: "var(--gap-sm)",
  },
});

const Person = styled("div", {
  base: {
    display: "flex",
    alignItems: "center",
    gap: "var(--gap-md)",
    paddingBlock: "var(--gap-sm)",
  },
});

const StaffMark = styled("span", {
  base: {
    ...typography.raw({ class: "label", size: "small" }),
    paddingInline: "var(--gap-md)",
    borderRadius: "var(--borderRadius-full)",
    color: "var(--md-sys-color-on-primary-container)",
    background: "var(--md-sys-color-primary-container)",
  },
});

const NameBase = styled("div", {
  base: {
    ...typography.raw({ class: "body" }),
    minWidth: 0,
    display: "flex",
  },
});
