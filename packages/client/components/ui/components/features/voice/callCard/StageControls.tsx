import { For, JSX, Match, Show, Switch } from "solid-js";

import { Trans, useLingui } from "@lingui/solid/macro";
import type { Participant } from "livekit-client";
import { styled } from "styled-system/jsx";

import { useUser } from "@revolt/markdown/users";
import {
  type StageAction,
  isStageStaff,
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
 * Staff open the stage list here. A member who was brought up can step down.
 */
export function StageButtons(props: { size: "xs" | "sm" }) {
  const voice = useVoice();
  const { t } = useLingui();
  const people = () => voice.stage()!;

  return (
    <Switch>
      <Match when={isStageStaff(people().me)}>
        <Show when={props.size !== "xs"}>
          <Badged>
            <IconButton
              size={props.size}
              variant={voice.stagePanel() ? "filled" : "tonal"}
              aria-label={t`Manage the stage`}
              onPress={() => voice.toggleStagePanel()}
              use:floating={{
                tooltip: { placement: "top", content: t`Manage the stage` },
              }}
            >
              <Symbol>groups</Symbol>
            </IconButton>
            <Show when={people().hands.length}>
              <HandCount>{people().hands.length}</HandCount>
            </Show>
          </Badged>
        </Show>
      </Match>
      <Match when={onStage(people().me)}>
        <IconButton
          size={props.size}
          variant="tonal"
          aria-label={t`Leave the stage`}
          onPress={() => voice.stageAction("down", people().me.identity)}
          use:floating={{
            tooltip: { placement: "top", content: t`Leave the stage` },
          }}
        >
          <Symbol>arrow_downward</Symbol>
        </IconButton>
      </Match>
    </Switch>
  );
}

/**
 * One line that says where I am and what I can do
 */
export function StageStatus() {
  const voice = useVoice();
  const people = () => voice.stage()!;
  const audience = () => people().hands.length + people().listening.length;

  return (
    <StatusLine role="status">
      <Switch
        fallback={<Trans>You're listening. Raise your hand to talk.</Trans>}
      >
        <Match when={onStage(people().me) && voice.microphone()}>
          <Trans>You're on stage and everyone can hear you.</Trans>
        </Match>
        <Match when={onStage(people().me)}>
          <Trans>You're on stage. Tap the microphone to talk.</Trans>
        </Match>
        <Match when={people().me.attributes.hand}>
          <Trans>Your hand is up. Staff can see it.</Trans>
        </Match>
      </Switch>{" "}
      <Count>
        <Trans>({audience()} listening)</Trans>
      </Count>
    </StatusLine>
  );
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
 * Staff: who has a hand up, who is on stage and who is listening
 */
export function StagePanel() {
  const voice = useVoice();
  const { t } = useLingui();
  const people = () => voice.stage();

  return (
    <Panel class={scrollableStyles()}>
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
              </PersonRow>
            )}
          </For>
        </Section>
        <Section title={t`Listening (${people()!.listening.length})`}>
          <For each={people()!.listening.slice(0, LISTENERS_SHOWN)}>
            {(person) => (
              <PersonRow person={person} plain>
                <Action person={person} action="up" text={t`Bring up`} />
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
      </Show>
    </Panel>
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
  children: JSX.Element;
}) {
  return (
    <Person>
      <Show
        when={!props.plain}
        fallback={<Name>{participantName(props.person)}</Name>}
      >
        <Account person={props.person} />
      </Show>
      {props.children}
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

const HandCount = styled("span", {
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
});

const StatusLine = styled("div", {
  base: {
    ...typography.raw({ class: "body" }),
    flexShrink: 0,
    textAlign: "center",
    color: "var(--md-sys-color-on-secondary-container)",
  },
});

/** Wraps to the next line in one piece on a phone */
const Count = styled("span", {
  base: { display: "inline-block" },
});

const Empty = styled("div", {
  base: {
    ...typography.raw({ class: "body" }),
    alignSelf: "center",
    color: "var(--md-sys-color-on-secondary-container)",
  },
});

const Panel = styled("div", {
  base: {
    flexGrow: 1,
    minHeight: 0,
    width: "100%",
    maxWidth: "640px",
    alignSelf: "center",
    // The card is dragged by touch when it floats, so allow scrolling here
    touchAction: "pan-y",
    color: "var(--md-sys-color-on-secondary-container)",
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

const NameBase = styled("div", {
  base: {
    ...typography.raw({ class: "body" }),
    flexGrow: 1,
    minWidth: 0,
    display: "flex",
  },
});
